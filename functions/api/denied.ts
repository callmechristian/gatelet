import type { GateletEnv } from '../../lib/gates'

type DeniedAdsenseConfig = {
  clientId: string | null
  slotIds: string[]
}

type DeniedConfigPayload = {
  ok: true
  denied: {
    adsense: DeniedAdsenseConfig
  }
}

function getConfiguredClientId(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue || !/^ca-pub-[0-9]+$/.test(trimmedValue)) {
    return null
  }

  return trimmedValue
}

function getConfiguredSlotId(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue || !/^\d+$/.test(trimmedValue)) {
    return null
  }

  return trimmedValue
}

export function onRequestGet(context: { env: GateletEnv }) {
  const clientId = getConfiguredClientId(context.env.GATELET_ADSENSE_CLIENT_ID)
  const slotIds = clientId
    ? [
        getConfiguredSlotId(context.env.GATELET_ADSENSE_DENIED_PRIMARY_SLOT),
        getConfiguredSlotId(context.env.GATELET_ADSENSE_DENIED_SECONDARY_SLOT),
      ].filter((slotId): slotId is string => Boolean(slotId))
    : []

  const payload: DeniedConfigPayload = {
    ok: true,
    denied: {
      adsense: {
        clientId,
        slotIds,
      },
    },
  }

  return Response.json(payload)
}