import {
  checkCreateRateLimit,
  deleteExpiredGateBySlug,
  runCleanupIfDue,
  MIN_PASSWORD_LENGTH,
  errorResponse,
  hashPassword,
  logAccessEvent,
  parseGateMode,
  parsePassAction,
  parseRetentionDays,
  recordCreateAttempt,
  readJsonBody,
  rateLimitResponse,
  type GateletEnv,
  validateLinks,
  validateSlug,
  verifyTurnstile,
} from '../../../lib/gates'

type CreateGateRequest = {
  captchaToken?: unknown
  slug?: unknown
  mode?: unknown
  passAction?: unknown
  retentionDays?: unknown
  password?: unknown
  links?: unknown
}

export async function onRequestPost(context: {
  env: GateletEnv
  request: Request
}) {
  const db = context.env.GATELET_DB

  if (!db) {
    return errorResponse(
      503,
      'database_unavailable',
      'Database binding unavailable. Add GATELET_DB to wrangler.jsonc.',
    )
  }

  await runCleanupIfDue(db, context.env)

  const createRateLimit = await checkCreateRateLimit(db, context.request, context.env)

  if (createRateLimit.limited) {
    return rateLimitResponse(
      'Too many gates created from this client. Try again later.',
      createRateLimit.retryAfterSeconds,
    )
  }

  await recordCreateAttempt(db, context.request)

  const body = await readJsonBody<CreateGateRequest>(context.request)

  if (!body) {
    return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.')
  }

  const slugResult = validateSlug(body.slug)

  if (!slugResult.ok) {
    return errorResponse(400, 'invalid_slug', slugResult.message)
  }

  const mode = parseGateMode(body.mode)

  if (!mode) {
    return errorResponse(400, 'invalid_mode', 'Mode must be CAPTCHA, password, or both.')
  }

  const passAction =
    body.passAction === undefined ? 'reveal' : parsePassAction(body.passAction)

  if (!passAction) {
    return errorResponse(
      400,
      'invalid_pass_action',
      'Pass action must be reveal or redirect.',
    )
  }

  if (passAction === 'redirect') {
    return errorResponse(
      403,
      'redirect_admin_only',
      'Immediate redirect is only available for admin-created gates.',
    )
  }

  const retentionResult = parseRetentionDays(body.retentionDays)

  if (!retentionResult.ok) {
    return errorResponse(400, 'invalid_retention', retentionResult.message)
  }

  const linksResult = validateLinks(body.links)

  if (!linksResult.ok) {
    return errorResponse(400, 'invalid_links', linksResult.message)
  }

  const password = typeof body.password === 'string' ? body.password.trim() : ''

  if (mode !== 'captcha' && password.length < MIN_PASSWORD_LENGTH) {
    return errorResponse(
      400,
      'invalid_password',
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    )
  }

  const createGateCaptchaSecret = context.env.TURNSTILE_SECRET_KEY?.trim() ?? ''
  const createGateCaptchaSiteKey = context.env.TURNSTILE_SITE_KEY?.trim() ?? ''
  const createGateCaptchaEnabled =
    createGateCaptchaSecret.length > 0 && createGateCaptchaSiteKey.length > 0

  if (createGateCaptchaEnabled) {
    const captchaToken = typeof body.captchaToken === 'string' ? body.captchaToken.trim() : ''

    if (!captchaToken) {
      return errorResponse(
        400,
        'invalid_captcha',
        'Complete CAPTCHA before creating a gate.',
      )
    }

    const captchaValid = await verifyTurnstile(
      createGateCaptchaSecret,
      captchaToken,
      context.request,
    )

    if (!captchaValid) {
      return errorResponse(400, 'invalid_captcha', 'CAPTCHA verification failed. Try again.')
    }
  }

  await deleteExpiredGateBySlug(db, slugResult.slug)

  const existingGate = await db
    .prepare('SELECT id FROM gates WHERE slug = ? LIMIT 1')
    .bind(slugResult.slug)
    .first<{ id: string }>()

  if (existingGate) {
    return errorResponse(409, 'slug_unavailable', 'That path is already taken.')
  }

  const gateId = crypto.randomUUID()
  const passwordHash = mode === 'captcha' ? null : await hashPassword(password)
  const expiryModifier =
    retentionResult.retentionDays === null
      ? null
      : `+${retentionResult.retentionDays} day${retentionResult.retentionDays === 1 ? '' : 's'}`
  const expiresAt =
    retentionResult.retentionDays === null
      ? null
      : new Date(
          Date.now() + retentionResult.retentionDays * 24 * 60 * 60 * 1000,
        ).toISOString()

  try {
    const statements = [
      db
        .prepare(
          `INSERT INTO gates (id, slug, mode, pass_action, password_hash, destination_count, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN NULL ELSE datetime('now', ?) END)`,
        )
        .bind(
          gateId,
          slugResult.slug,
          mode,
          passAction,
          passwordHash,
          linksResult.links.length,
          expiryModifier,
          expiryModifier,
        ),
      ...linksResult.links.map((link, index) =>
        db
          .prepare(
            `INSERT INTO gate_links (id, gate_id, position, destination_url)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(crypto.randomUUID(), gateId, index, link),
      ),
    ]

    await db.batch(statements)
    await logAccessEvent(db, gateId, 'create', context.request)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gate creation failed.'

    if (message.toLowerCase().includes('unique')) {
      return errorResponse(409, 'slug_unavailable', 'That path is already taken.')
    }

    return errorResponse(500, 'create_failed', 'Gate creation failed.')
  }

  const url = new URL(context.request.url)

  return Response.json(
    {
      ok: true,
      gate: {
        slug: slugResult.slug,
        mode,
        passAction,
        linkCount: linksResult.links.length,
        retentionDays: retentionResult.retentionDays,
        expiresAt,
        url: `${url.origin}/${slugResult.slug}`,
      },
    },
    { status: 201 },
  )
}