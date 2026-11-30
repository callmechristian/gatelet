import {
  deleteExpiredGateBySlug,
  runCleanupIfDue,
  errorResponse,
  hashPassword,
  isAdminApiRequestAuthorized,
  logAccessEvent,
  MIN_PASSWORD_LENGTH,
  parseGateMode,
  parsePassAction,
  readJsonBody,
  validateLinks,
  validateSlug,
  type GateletEnv,
} from '../../../lib/gates'

type AdminCreateGateRequest = {
  slug?: unknown
  mode?: unknown
  passAction?: unknown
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

  if (!isAdminApiRequestAuthorized(context.request, context.env)) {
    return errorResponse(403, 'admin_forbidden', 'Admin gate creation is not allowed.')
  }

  const body = await readJsonBody<AdminCreateGateRequest>(context.request)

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

  const passAction = body.passAction === undefined ? 'reveal' : parsePassAction(body.passAction)

  if (!passAction) {
    return errorResponse(
      400,
      'invalid_pass_action',
      'Pass action must be reveal or redirect.',
    )
  }

  const linksResult = validateLinks(body.links)

  if (!linksResult.ok) {
    return errorResponse(400, 'invalid_links', linksResult.message)
  }

  if (passAction === 'redirect' && linksResult.links.length !== 1) {
    return errorResponse(
      400,
      'invalid_pass_action',
      'Immediate redirect requires exactly one link.',
    )
  }

  const password = typeof body.password === 'string' ? body.password.trim() : ''

  if (mode !== 'captcha' && password.length < MIN_PASSWORD_LENGTH) {
    return errorResponse(
      400,
      'invalid_password',
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    )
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

  try {
    const statements = [
      db
        .prepare(
          `INSERT INTO gates (
             id,
             slug,
             mode,
             pass_action,
             password_hash,
             destination_count,
             expires_at,
             is_admin_permanent
           )
           VALUES (?, ?, ?, ?, ?, ?, NULL, 1)`,
        )
        .bind(
          gateId,
          slugResult.slug,
          mode,
          passAction,
          passwordHash,
          linksResult.links.length,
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
    const message = error instanceof Error ? error.message : 'Admin gate creation failed.'

    if (message.toLowerCase().includes('unique')) {
      return errorResponse(409, 'slug_unavailable', 'That path is already taken.')
    }

    return errorResponse(500, 'create_failed', 'Admin gate creation failed.')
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
        retentionDays: null,
        expiresAt: null,
        url: `${url.origin}/${slugResult.slug}`,
      },
    },
    { status: 201 },
  )
}