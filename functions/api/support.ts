import type { GateletEnv } from '../../lib/gates'

type SupportConfigPayload = {
  ok: true
  support: {
    monthlyUrl: string | null
    oneTimeUrl: string | null
  }
}

function getConfiguredUrl(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue) {
    return null
  }

  try {
    const url = new URL(trimmedValue)

    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

export function onRequestGet(context: { env: GateletEnv }) {
  const payload: SupportConfigPayload = {
    ok: true,
    support: {
      monthlyUrl: getConfiguredUrl(context.env.STRIPE_SUPPORT_MONTHLY_URL),
      oneTimeUrl: getConfiguredUrl(context.env.STRIPE_SUPPORT_ONE_TIME_URL),
    },
  }

  return Response.json(payload)
}