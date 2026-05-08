import type { GateletEnv } from '../../lib/gates'

type DeniedAdSlot = {
  ctaLabel: string
  description: string
  title: string
  url: string
}

type DeniedConfigPayload = {
  ok: true
  denied: {
    slots: DeniedAdSlot[]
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
  const configuredSlots = [
    {
      ctaLabel: 'Open featured sponsor',
      description: 'Primary sponsored exit for failed gate traffic.',
      title: 'Featured sponsor',
      url: getConfiguredUrl(context.env.GATELET_DENIED_PRIMARY_URL),
    },
    {
      ctaLabel: 'See another sponsor',
      description: 'Secondary clickout for visitors who keep browsing.',
      title: 'Another sponsored route',
      url: getConfiguredUrl(context.env.GATELET_DENIED_SECONDARY_URL),
    },
    {
      ctaLabel: 'Open one more route',
      description: 'A third sponsored option for denied traffic.',
      title: 'One more sponsored exit',
      url: getConfiguredUrl(context.env.GATELET_DENIED_TERTIARY_URL),
    },
  ].filter((slot): slot is DeniedAdSlot => Boolean(slot.url))

  const payload: DeniedConfigPayload = {
    ok: true,
    denied: {
      slots: configuredSlots,
    },
  }

  return Response.json(payload)
}