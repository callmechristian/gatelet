import {
  runCleanupIfDue,
  checkRequestRateLimit,
  errorResponse,
  findGateBySlug,
  rateLimitResponse,
  validateSlug,
  type GateletEnv,
} from '../../../../lib/gates'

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

  const availabilityRateLimit = await checkRequestRateLimit(
    db,
    context.request,
    context.env,
    'availability',
  )

  if (availabilityRateLimit.limited) {
    return rateLimitResponse(
      'Too many availability checks from this client. Try again shortly.',
      availabilityRateLimit.retryAfterSeconds,
    )
  }

  await runCleanupIfDue(db, context.env)

  const rawSlug = Array.isArray(context.params.slug)
    ? context.params.slug[0] ?? ''
    : context.params.slug ?? ''
  const slugResult = validateSlug(rawSlug)

  if (!slugResult.ok) {
    return Response.json({
      ok: true,
      availability: {
        available: false,
        message: slugResult.message,
      },
    })
  }

  const gate = await findGateBySlug(db, slugResult.slug)

  return Response.json({
    ok: true,
    availability: {
      available: !gate,
      message: gate ? 'That path is already taken.' : 'Path available.',
    },
  })
}