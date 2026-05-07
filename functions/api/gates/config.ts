import type { GateletEnv } from '../../../lib/gates'

type CreateGateConfigPayload = {
  ok: true
  captchaSiteKey: string | null
  createGateCaptchaConfigured: boolean
}

export function onRequestGet(context: { env: GateletEnv }) {
  const captchaSiteKey = context.env.TURNSTILE_SITE_KEY?.trim() ?? ''
  const captchaSecretKey = context.env.TURNSTILE_SECRET_KEY?.trim() ?? ''
  const createGateCaptchaConfigured =
    captchaSiteKey.length > 0 && captchaSecretKey.length > 0

  const payload: CreateGateConfigPayload = {
    ok: true,
    captchaSiteKey: createGateCaptchaConfigured ? captchaSiteKey : null,
    createGateCaptchaConfigured,
  }

  return Response.json(payload)
}