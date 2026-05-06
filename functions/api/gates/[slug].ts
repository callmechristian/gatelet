import {
  errorResponse,
  findGateBySlug,
  normalizeSlug,
  type GateletEnv,
} from '../../../lib/gates'

export async function onRequestGet(context: {
  env: GateletEnv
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

  return Response.json({
    ok: true,
    gate: {
      slug: gate.slug,
      mode: gate.mode,
      linkCount: gate.linkCount,
      requiresPassword: gate.mode !== 'captcha',
      requiresCaptcha,
      captchaConfigured: requiresCaptcha
        ? Boolean(context.env.TURNSTILE_SECRET_KEY?.trim())
        : false,
    },
  })
}