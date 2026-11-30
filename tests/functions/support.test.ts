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
        recurringLabel: string | null
        monthlyAvailable: boolean
        oneTimeAvailable: boolean
      }
    }

    expect(payload).toEqual({
      ok: true,
      support: {
        coverage: null,
        publishableKey: 'pk_test_support',
        recurringLabel: null,
        monthlyAvailable: false,
        oneTimeAvailable: true,
      },
    })
  })

  it('returns a rolling 12-month support balance based on linked paid Stripe support transactions', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))

    fetchMock.mockImplementation(async (input) => {
      const url = String(input)

      if (url.includes('/v1/checkout/sessions?')) {
        return createJsonResponse({
          data: [
            {
              id: 'cs_support_1',
              payment_status: 'paid',
              amount_total: 2500,
              currency: 'eur',
              metadata: {
                source: 'gatelet_support',
                support_mode: 'one_time',
              },
            },
            {
              id: 'cs_ignore',
              payment_status: 'paid',
              amount_total: 1900,
              currency: 'eur',
              metadata: {
                source: 'something_else',
                support_mode: 'one_time',
              },
            },
          ],
          has_more: false,
        })
      }

      if (url.includes('/v1/invoices?')) {
        return createJsonResponse({
          data: [
            {
              id: 'in_support_1',
              amount_paid: 3500,
              currency: 'eur',
              lines: {
                data: [{
                  price: {
                    id: 'price_monthly',
                    recurring: {
                      interval: 'year',
                      interval_count: 1,
                    },
                  },
                }],
              },
            },
            {
              id: 'in_ignore',
              amount_paid: 4200,
              currency: 'eur',
              lines: {
                data: [{ price: { id: 'price_other' } }],
              },
            },
          ],
          has_more: false,
        })
      }

      if (url.includes('/v1/prices/price_monthly')) {
        return createJsonResponse({
          id: 'price_monthly',
          recurring: {
            interval: 'year',
            interval_count: 1,
          },
        })
      }

      throw new Error(`Unexpected Stripe request: ${url}`)
    })

    const response = await onRequestGet(
      createContext({
        GATELET_SUPPORT_CURRENCY: 'eur',
        GATELET_SUPPORT_MONTHLY_COST_CENTS: '1000',
        STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
        STRIPE_SECRET_KEY: 'sk_test_support',
        STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
        STRIPE_SUPPORT_RECURRING_PRICE_ID: 'price_monthly',
      }),
    )

    const payload = (await response.json()) as {
      ok: true
      support: {
        recurringLabel: string | null
        coverage: {
          windowLabel: string
          currency: string
          monthlyCostCents: number
          annualCostCents: number
          raisedCents: number
          balanceCents: number
          deficitCents: number
          surplusCents: number
          oneTimeCents: number
          recurringCents: number
          oneTimeTransactions: number
          recurringTransactions: number
          totalTransactions: number
          coverageRatio: number
          coveragePercent: number
          inTheRed: boolean
          recurringLabel: string
          yearsFunded: number
        } | null
      }
    }

    expect(payload.support.recurringLabel).toBe('Yearly support')
    expect(payload.support.coverage).toEqual({
      windowLabel: 'Last 12 months',
      currency: 'eur',
      monthlyCostCents: 1000,
      annualCostCents: 12000,
      raisedCents: 6000,
      balanceCents: -6000,
      deficitCents: 6000,
      surplusCents: 0,
      oneTimeCents: 2500,
      recurringCents: 3500,
      oneTimeTransactions: 1,
      recurringTransactions: 1,
      totalTransactions: 2,
      coverageRatio: 0.5,
      coveragePercent: 50,
      inTheRed: true,
      recurringLabel: 'Yearly support',
      yearsFunded: 0,
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/v1/checkout/sessions?'))).toBe(true)
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/v1/invoices?'))).toBe(true)
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/v1/prices/price_monthly'))).toBe(true)
  })

  it('adds recurring and one-time payments into the 12-month balance and reports years funded', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))

    fetchMock.mockImplementation(async (input) => {
      const url = String(input)

      if (url.includes('/v1/checkout/sessions?')) {
        return createJsonResponse({
          data: [
            {
              id: 'cs_support_profit',
              payment_status: 'paid',
              amount_total: 5000,
              currency: 'eur',
              metadata: {
                source: 'gatelet_support',
                support_mode: 'one_time',
              },
            },
          ],
          has_more: false,
        })
      }

      if (url.includes('/v1/invoices?')) {
        return createJsonResponse({
          data: [
            {
              id: 'in_support_yearly',
              amount_paid: 12000,
              currency: 'eur',
              lines: {
                data: [{
                  amount: 12000,
                  price: {
                    id: 'price_yearly',
                    recurring: {
                      interval: 'year',
                      interval_count: 1,
                    },
                  },
                }],
              },
            },
          ],
          has_more: false,
        })
      }

      if (url.includes('/v1/prices/price_yearly')) {
        return createJsonResponse({
          id: 'price_yearly',
          recurring: {
            interval: 'year',
            interval_count: 1,
          },
        })
      }

      throw new Error(`Unexpected Stripe request: ${url}`)
    })

    const response = await onRequestGet(
      createContext({
        GATELET_SUPPORT_CURRENCY: 'eur',
        GATELET_SUPPORT_MONTHLY_COST_CENTS: '1000',
        STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
        STRIPE_SECRET_KEY: 'sk_test_support',
        STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
        STRIPE_SUPPORT_RECURRING_PRICE_ID: 'price_yearly',
      }),
    )

    const payload = (await response.json()) as {
      ok: true
      support: {
        coverage: {
          balanceCents: number
          surplusCents: number
          recurringCents: number
          recurringTransactions: number
          recurringLabel: string
          yearsFunded: number
        } | null
      }
    }

    expect(payload.support.coverage).toMatchObject({
      balanceCents: 5000,
      surplusCents: 5000,
      recurringCents: 12000,
      recurringTransactions: 1,
      recurringLabel: 'Yearly support',
      yearsFunded: 5 / 12,
    })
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

  it('returns a generic error and hides the Stripe error message when checkout session creation fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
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
      message: 'Support checkout could not be created. Try again later.',
    })
    expect(JSON.stringify(payload)).not.toContain('No such price')
    expect(errorSpy).toHaveBeenCalled()
  })
})
