import { describe, expect, it } from 'vitest'

import { onRequestGet } from '../../functions/api/denied'

describe('onRequestGet denied config', () => {
  it('returns empty AdSense config when the client id is missing', async () => {
    const response = onRequestGet({
      env: {
        GATELET_ADSENSE_DENIED_PRIMARY_SLOT: '1234567890',
      },
    })

    const payload = (await response.json()) as {
      ok: true
      denied: {
        adsense: {
          clientId: string | null
          slotIds: string[]
        }
      }
    }

    expect(payload).toEqual({
      ok: true,
      denied: {
        adsense: {
          clientId: null,
          slotIds: [],
        },
      },
    })
  })

  it('returns the configured AdSense client id and valid slot ids', async () => {
    const response = onRequestGet({
      env: {
        GATELET_ADSENSE_CLIENT_ID: 'ca-pub-1234567890123456',
        GATELET_ADSENSE_DENIED_PRIMARY_SLOT: '1234567890',
        GATELET_ADSENSE_DENIED_SECONDARY_SLOT: 'invalid-slot',
      },
    })

    const payload = (await response.json()) as {
      ok: true
      denied: {
        adsense: {
          clientId: string | null
          slotIds: string[]
        }
      }
    }

    expect(payload).toEqual({
      ok: true,
      denied: {
        adsense: {
          clientId: 'ca-pub-1234567890123456',
          slotIds: ['1234567890'],
        },
      },
    })
  })
})