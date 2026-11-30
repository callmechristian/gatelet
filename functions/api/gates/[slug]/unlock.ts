import {
  checkFailedUnlockRateLimit,
  checkGateFailureLockout,
  runCleanupIfDue,
  errorResponse,
  findGateBySlug,
  getFailureRedirectUrl,
  getGateLinks,
  issueGateUnlockChallenge,
  logAccessEvent,
  normalizeSlug,
  readJsonBody,
  recordGatePasswordFailure,
  rateLimitResponse,
  shouldRedirectAfterFailedVerification,
  verifyGateUnlockChallenge,
  verifyPassword,
  verifyTurnstile,
  type GateletEnv,
} from '../../../../lib/gates'

type UnlockGateRequest = {
  password?: unknown
  captchaToken?: unknown
  challengeId?: unknown
  challengeAnswer?: unknown
}

export async function onRequestPost(context: {
  env: GateletEnv
  params: {
    slug?: string | string[]
  }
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

  const failureRedirectUrl = getFailureRedirectUrl(context.request)
  const failedUnlockRateLimit = await checkFailedUnlockRateLimit(
    db,
    gate.id,
    context.request,
    context.env,
  )

  if (failedUnlockRateLimit.limited) {
    const shouldRedirect = await shouldRedirectAfterFailedVerification(
      db,
      gate.id,
      context.request,
    )

    return rateLimitResponse(
      'Too many failed attempts for this gate. Try again later.',
      failedUnlockRateLimit.retryAfterSeconds,
      shouldRedirect ? failureRedirectUrl : undefined,
    )
  }

  if (gate.mode !== 'captcha') {
    const gateLockout = await checkGateFailureLockout(db, gate.id, context.env)

    if (gateLockout.limited) {
      return rateLimitResponse(
        'Too many failed attempts for this gate. Try again later.',
        gateLockout.retryAfterSeconds,
      )
    }
  }

  const body = await readJsonBody<UnlockGateRequest>(context.request)

  if (!body) {
    return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.')
  }

  const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : ''
  const challengeAnswer =
    typeof body.challengeAnswer === 'string' ? body.challengeAnswer.trim() : ''
  const normalizedChallengeAnswer = challengeAnswer.toLowerCase()

  if (normalizedChallengeAnswer === 'yes') {
    await logAccessEvent(db, gate.id, 'fail', context.request)

    return errorResponse(
      401,
      'ai_self_reported',
      'Self-reported AI traffic is sent straight to the denied page.',
      failureRedirectUrl,
    )
  }

  if (gate.mode !== 'password') {
    const turnstileSecret = context.env.TURNSTILE_SECRET_KEY?.trim()

    if (!turnstileSecret) {
      return errorResponse(
        503,
        'captcha_unavailable',
        'CAPTCHA verification is not configured yet.',
      )
    }

    const captchaToken =
      typeof body.captchaToken === 'string' ? body.captchaToken.trim() : ''

    if (!captchaToken) {
      return errorResponse(400, 'captcha_required', 'CAPTCHA token required.')
    }

    const captchaValid = await verifyTurnstile(
      turnstileSecret,
      captchaToken,
      context.request,
      'unlock',
    )

    if (!captchaValid) {
      await logAccessEvent(db, gate.id, 'fail', context.request)
      const shouldRedirect = await shouldRedirectAfterFailedVerification(
        db,
        gate.id,
        context.request,
      )
      return errorResponse(
        401,
        'captcha_invalid',
        'CAPTCHA verification failed.',
        shouldRedirect ? failureRedirectUrl : undefined,
      )
    }
  }

  if (gate.mode !== 'captcha') {
    const password = typeof body.password === 'string' ? body.password.trim() : ''
    const passwordValid = await verifyPassword(password, gate.passwordHash)

    if (!passwordValid) {
      await recordGatePasswordFailure(db, gate.id, context.env)
      await logAccessEvent(db, gate.id, 'fail', context.request)
      const shouldRedirect = await shouldRedirectAfterFailedVerification(
        db,
        gate.id,
        context.request,
      )
      return errorResponse(
        401,
        'invalid_password',
        'Invalid password.',
        shouldRedirect ? failureRedirectUrl : undefined,
      )
    }
  }

  if (!challengeId || !challengeAnswer) {
    const challenge = await issueGateUnlockChallenge(db, gate.id, context.request)

    return Response.json(
      {
        ok: false,
        error: 'challenge_required',
        message: 'Answer the anti-bot question before unlocking.',
        challenge,
      },
      { status: 400 },
    )
  }

  const challengeValid = await verifyGateUnlockChallenge(
    db,
    gate.id,
    challengeId,
    challengeAnswer,
    context.request,
  )

  if (!challengeValid) {
    const challenge = await issueGateUnlockChallenge(db, gate.id, context.request)

    return Response.json(
      {
        ok: false,
        error: 'challenge_invalid',
        message: 'That answer missed the anti-bot prompt. Try the fresh one below.',
        challenge,
      },
      { status: 401 },
    )
  }

  const links = await getGateLinks(db, gate.id)

  if (gate.passAction === 'redirect') {
    const redirectUrl = links[0]

    if (!redirectUrl) {
      return errorResponse(500, 'redirect_unavailable', 'Redirect target unavailable.')
    }

    await logAccessEvent(db, gate.id, 'pass', context.request)

    return Response.json({
      ok: true,
      redirectUrl,
    })
  }

  await logAccessEvent(db, gate.id, 'reveal', context.request)

  return Response.json({
    ok: true,
    links,
  })
}