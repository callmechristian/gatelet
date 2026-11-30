import {
  runCleanupIfDue,
  checkRequestRateLimit,
  errorResponse,
  findGateBySlug,
  getFailureRedirectUrl,
  issueGateUnlockChallenge,
  normalizeSlug,
  rateLimitResponse,
  type GateletEnv,
} from '../../../lib/gates'

export async function onRequestGet(context: {
  env: GateletEnv
  request: Request
  params: {
    slug?: string | string[]
  }
}) {
  const db = context.env.GATELET_DB

  if (!db) {
    return errorResponse(
      503,
      'database_unavailable',
      'Database binding unavailable. Add GATELET_DB to wrangler.jsonc.',
    )
  }

  const lookupRateLimit = await checkRequestRateLimit(
    db,
    context.request,
    context.env,
    'lookup',
  )

  if (lookupRateLimit.limited) {
    return rateLimitResponse(
      'Too many lookups from this client. Try again shortly.',
      lookupRateLimit.retryAfterSeconds,
    )
  }

  await runCleanupIfDue(db, context.env)

  const rawSlug = Array.isArray(context.params.slug)
    ? context.params.slug[0] ?? ''
    : context.params.slug ?? ''
  const slug = normalizeSlug(rawSlug)

  if (!slug) {
    return errorResponse(404, 'gate_not_found', 'Gate not found.')
  }

  const gate = await findGateBySlug(db, slug)

  if (!gate || gate.status !== 'active') {
    return errorResponse(404, 'gate_not_found', 'Gate not found.')
  }

  const requiresCaptcha = gate.mode !== 'password'
  const turnstileSiteKey = context.env.TURNSTILE_SITE_KEY?.trim() ?? ''
  const captchaConfigured = requiresCaptcha
    ? Boolean(context.env.TURNSTILE_SECRET_KEY?.trim() && turnstileSiteKey)
    : false
  const failureRedirectUrl = getFailureRedirectUrl(context.request)
  const aiChallenge = await issueGateUnlockChallenge(db, gate.id, context.request)

  return Response.json({
    ok: true,
    gate: {
      slug: gate.slug,
      mode: gate.mode,
      passAction: gate.passAction,
      linkCount: gate.linkCount,
      requiresPassword: gate.mode !== 'captcha',
      requiresCaptcha,
      captchaConfigured,
      captchaSiteKey: captchaConfigured ? turnstileSiteKey : null,
      failureRedirectUrl,
      aiChallenge,
    },
  })
}