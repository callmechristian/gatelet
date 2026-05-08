import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateletEnv } from '../../lib/gates'
import { onRequestGet, onRequestPost } from '../../functions/api/support'

const fetchMock = vi.fn<typeof fetch>()

function createJsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json',
    },
  })
}

function createContext(envOverrides: Partial<GateletEnv> = {}, request?: Request) {
  return {
    env: {
      ...envOverrides,
    },
    request,
  }
}

describe('support checkout config and session creation', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('returns embedded checkout availability based on configured prices and keys', async () => {
    const response = await onRequestGet(
      createContext({
        STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
        STRIPE_SECRET_KEY: 'sk_test_support',
        STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
      }),
    )

    const payload = (await response.json()) as {
      ok: true
      support: {
        coverage: null
        publishableKey: string | null
        monthlyAvailable: boolean
        oneTimeAvailable: boolean
      }
    }

    expect(payload).toEqual({
      ok: true,
      support: {
        coverage: null,
        publishableKey: 'pk_test_support',
        monthlyAvailable: false,
        oneTimeAvailable: true,
      },
    })
  })

  it('returns a monthly coverage snapshot based on paid Stripe support transactions', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))

    fetchMock
      .mockResolvedValueOnce(
        createJsonResponse({
          data: [
            {
              id: 'cs_support_1',
              payment_status: 'paid',
              amount_total: 2500,
              currency: 'usd',
              metadata: {
                source: 'gatelet_support',
                support_mode: 'one_time',
              },
            },
            {
              id: 'cs_ignore',
              payment_status: 'paid',
              amount_total: 1900,
              currency: 'usd',
              metadata: {
                source: 'something_else',
                support_mode: 'one_time',
              },
            },
          ],
          has_more: false,
        }),
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          data: [
            {
              id: 'in_support_1',
              amount_paid: 3500,
              currency: 'usd',
              lines: {
                data: [{ price: { id: 'price_monthly' } }],
              },
            },
            {
              id: 'in_ignore',
              amount_paid: 4200,
              currency: 'usd',
              lines: {
                data: [{ price: { id: 'price_other' } }],
              },
            },
          ],
          has_more: false,
        }),
      )

    const response = await onRequestGet(
      createContext({
        GATELET_SUPPORT_CURRENCY: 'usd',
        GATELET_SUPPORT_MONTHLY_COST_CENTS: '10000',
        STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
        STRIPE_SECRET_KEY: 'sk_test_support',
        STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
        STRIPE_SUPPORT_MONTHLY_PRICE_ID: 'price_monthly',
      }),
    )

    const payload = (await response.json()) as {
      ok: true
      support: {
        coverage: {
          monthLabel: string
          currency: string
          monthlyCostCents: number
          raisedCents: number
          remainingCents: number
          surplusCents: number
          oneTimeCents: number
          monthlyCents: number
          oneTimeTransactions: number
          monthlyTransactions: number
          totalTransactions: number
          coverageRatio: number
          coveragePercent: number
          inTheRed: boolean
        } | null
      }
    }

    expect(payload.support.coverage).toEqual({
      monthLabel: 'May 2026',
      currency: 'usd',
      monthlyCostCents: 10000,
      raisedCents: 6000,
      remainingCents: 4000,
      surplusCents: 0,
      oneTimeCents: 2500,
      monthlyCents: 3500,
      oneTimeTransactions: 1,
      monthlyTransactions: 1,
      totalTransactions: 2,
      coverageRatio: 0.6,
      coveragePercent: 60,
      inTheRed: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/v1/checkout/sessions?')
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/v1/invoices?')
  })

  it('returns a support-option error when the selected price is missing', async () => {
    const response = await onRequestPost(
      createContext(
        {
          STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
          STRIPE_SECRET_KEY: 'sk_test_support',
        },
        new Request('https://gatelet.test/api/support', {
          method: 'POST',
          body: JSON.stringify({ mode: 'monthly' }),
          headers: {
            'content-type': 'application/json',
          },
        }),
      ),
    )

    const payload = (await response.json()) as {
      ok: false
      error: string
      message: string
    }

    expect(response.status).toBe(503)
    expect(payload).toEqual({
      ok: false,
      error: 'support_option_unavailable',
      message: 'That support option is not configured yet.',
    })
  })

  it('creates an embedded checkout session for one-time support', async () => {
    fetchMock.mockResolvedValue(createJsonResponse({ client_secret: 'cs_test_123' }))

    const response = await onRequestPost(
      createContext(
        {
          STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
          STRIPE_SECRET_KEY: 'sk_test_support',
          STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
        },
        new Request('https://gatelet.test/api/support', {
          method: 'POST',
          body: JSON.stringify({ mode: 'one_time' }),
          headers: {
            'content-type': 'application/json',
          },
        }),
      ),
    )

    const payload = (await response.json()) as {
      ok: true
      checkout: {
        clientSecret: string
        mode: 'one_time'
      }
    }

    expect(response.status).toBe(200)
    expect(payload).toEqual({
      ok: true,
      checkout: {
        clientSecret: 'cs_test_123',
        mode: 'one_time',
      },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const [, requestInit] = fetchMock.mock.calls[0]
    const body = requestInit?.body as URLSearchParams

    expect(requestInit).toMatchObject({
      method: 'POST',
      headers: {
        authorization: 'Bearer sk_test_support',
        'content-type': 'application/x-www-form-urlencoded',
      },
    })
    expect(body.get('mode')).toBe('payment')
    expect(body.get('ui_mode')).toBe('embedded_page')
    expect(body.get('redirect_on_completion')).toBe('never')
    expect(body.get('line_items[0][price]')).toBe('price_one_time')
    expect(body.get('customer_creation')).toBe('always')
    expect(body.get('metadata[source]')).toBe('gatelet_support')
    expect(body.get('metadata[support_mode]')).toBe('one_time')
  })

  it('surfaces the Stripe error message when checkout session creation fails', async () => {
    fetchMock.mockResolvedValue(createJsonResponse({ error: { message: 'No such price.' } }, 400))

    const response = await onRequestPost(
      createContext(
        {
          STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
          STRIPE_SECRET_KEY: 'sk_test_support',
          STRIPE_SUPPORT_MONTHLY_PRICE_ID: 'price_monthly',
        },
        new Request('https://gatelet.test/api/support', {
          method: 'POST',
          body: JSON.stringify({ mode: 'monthly' }),
          headers: {
            'content-type': 'application/json',
          },
        }),
      ),
    )

    const payload = (await response.json()) as {
      ok: false
      error: string
      message: string
    }

    expect(response.status).toBe(502)
    expect(payload).toEqual({
      ok: false,
      error: 'support_checkout_failed',
      message: 'No such price.',
    })
  })
})
