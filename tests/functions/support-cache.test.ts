import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateletDatabase, GateletEnv } from '../../lib/gates'
import { onRequestGet, onRequestPost } from '../../functions/api/support'

type CacheRow = { payload: string; fetched_at: number; refresh_lock_until: number }

function createFakeDatabase(options: { counterOverride?: number } = {}) {
  const cache = new Map<string, CacheRow>()
  const counters = new Map<string, number>()

  const db = {
    prepare(query: string) {
      let bindings: unknown[] = []

      return {
        bind(...values: unknown[]) {
          bindings = values
          return this
        },
        async first() {
          if (query.includes('SELECT hits')) {
            const key = `${bindings[0]}|${bindings[1]}`
            return { hits: options.counterOverride ?? counters.get(key) ?? 0 }
          }

          if (query.includes('INSERT INTO request_counters')) {
            const key = `${bindings[0]}|${bindings[1]}`
            const hits = (counters.get(key) ?? 0) + 1
            counters.set(key, hits)
            return { hits: options.counterOverride ?? hits }
          }

          if (query.includes('SELECT payload')) {
            const row = cache.get(String(bindings[0]))
            return row ? { ...row } : null
          }

          if (query.includes('INSERT INTO support_cache')) {
            const key = String(bindings[0])
            const row = cache.get(key)

            if (!row) {
              cache.set(key, {
                payload: '',
                fetched_at: 0,
                refresh_lock_until: Number(bindings[1]),
              })
              return { cache_key: key }
            }

            if (row.refresh_lock_until <= Number(bindings[2])) {
              row.refresh_lock_until = Number(bindings[1])
              return { cache_key: key }
            }

            return null
          }

          return null
        },
        async all() {
          return { results: [] }
        },
        async run() {
          if (query.includes('SET payload')) {
            const key = String(bindings[2])
            const row = cache.get(key)

            if (row) {
              row.payload = String(bindings[0])
              row.fetched_at = Number(bindings[1])
              row.refresh_lock_until = 0
            }
          } else if (query.includes('SET refresh_lock_until')) {
            const row = cache.get(String(bindings[1]))

            if (row) {
              row.refresh_lock_until = Number(bindings[0])
            }
          }

          return {}
        },
      }
    },
    batch: vi.fn(),
  } as unknown as GateletDatabase

  return { db, cache }
}

const fetchMock = vi.fn<typeof fetch>()

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stripeCalls(prefix: string) {
  return fetchMock.mock.calls.filter(([input]) => String(input).includes(prefix)).length
}

function createEnv(db: GateletDatabase, overrides: Partial<GateletEnv> = {}): GateletEnv {
  return {
    GATELET_DB: db,
    GATELET_SUPPORT_CURRENCY: 'eur',
    GATELET_SUPPORT_MONTHLY_COST_CENTS: '1000',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
    STRIPE_SECRET_KEY: 'sk_test_support',
    STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
    STRIPE_SUPPORT_RECURRING_PRICE_ID: 'price_monthly',
    ...overrides,
  }
}

function getRequest(ip = '203.0.113.10') {
  return new Request('https://gatelet.test/api/support', {
    headers: { 'cf-connecting-ip': ip },
  })
}

function mockHealthyStripe(oneTimeAmount = 2500) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input)

    if (url.includes('/v1/checkout/sessions?')) {
      return json({
        data: [
          {
            id: 'cs_1',
            payment_status: 'paid',
            amount_total: oneTimeAmount,
            currency: 'eur',
            metadata: { source: 'gatelet_support', support_mode: 'one_time' },
          },
        ],
        has_more: false,
      })
    }

    if (url.includes('/v1/invoices?')) {
      return json({ data: [], has_more: false })
    }

    if (url.includes('/v1/prices/price_monthly')) {
      return json({ id: 'price_monthly', recurring: { interval: 'month', interval_count: 1 } })
    }

    throw new Error(`Unexpected Stripe request: ${url}`)
  })
}

type SupportBody = { support: { coverage: { oneTimeCents: number } | null } }

describe('support coverage cache and rate limits', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('lists Stripe once and serves repeat visitors from the cache', async () => {
    const { db } = createFakeDatabase()
    mockHealthyStripe()

    const first = (await (
      await onRequestGet({ env: createEnv(db), request: getRequest('203.0.113.1') })
    ).json()) as SupportBody
    const callsAfterFirst = fetchMock.mock.calls.length

    for (let index = 2; index < 12; index += 1) {
      const response = await onRequestGet({
        env: createEnv(db),
        request: getRequest(`203.0.113.${index}`),
      })
      const body = (await response.json()) as SupportBody

      expect(body.support.coverage?.oneTimeCents).toBe(2500)
    }

    expect(first.support.coverage?.oneTimeCents).toBe(2500)
    expect(callsAfterFirst).toBe(3)
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst)
    expect(stripeCalls('/v1/checkout/sessions?')).toBe(1)
    expect(stripeCalls('/v1/invoices?')).toBe(1)
  })

  it('refreshes after the cache lifetime and honours GATELET_SUPPORT_CACHE_MINUTES', async () => {
    const { db } = createFakeDatabase()
    mockHealthyStripe(2500)
    const env = createEnv(db, { GATELET_SUPPORT_CACHE_MINUTES: '10' })

    await onRequestGet({ env, request: getRequest() })
    vi.setSystemTime(new Date('2026-05-14T12:09:00Z'))
    await onRequestGet({ env, request: getRequest() })
    expect(stripeCalls('/v1/checkout/sessions?')).toBe(1)

    mockHealthyStripe(9900)
    vi.setSystemTime(new Date('2026-05-14T12:11:00Z'))
    const refreshed = (await (
      await onRequestGet({ env, request: getRequest() })
    ).json()) as SupportBody

    expect(stripeCalls('/v1/checkout/sessions?')).toBe(2)
    expect(refreshed.support.coverage?.oneTimeCents).toBe(9900)
  })

  it('keeps serving the stale value and backs off when Stripe fails during a refresh', async () => {
    const { db } = createFakeDatabase()
    mockHealthyStripe(2500)
    const env = createEnv(db)

    await onRequestGet({ env, request: getRequest() })
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json({ error: { message: 'down' } }, 500))

    vi.setSystemTime(new Date('2026-05-14T12:20:00Z'))
    const stale = (await (
      await onRequestGet({ env, request: getRequest() })
    ).json()) as SupportBody
    const callsAfterFailure = fetchMock.mock.calls.length

    vi.setSystemTime(new Date('2026-05-14T12:20:10Z'))
    const stillStale = (await (
      await onRequestGet({ env, request: getRequest() })
    ).json()) as SupportBody

    expect(stale.support.coverage?.oneTimeCents).toBe(2500)
    expect(stillStale.support.coverage?.oneTimeCents).toBe(2500)
    expect(callsAfterFailure).toBeGreaterThan(0)
    expect(fetchMock.mock.calls.length).toBe(callsAfterFailure)
  })

  it('does not cache a failed first load', async () => {
    const { db, cache } = createFakeDatabase()
    fetchMock.mockResolvedValue(json({ error: { message: 'down' } }, 500))
    const env = createEnv(db)

    const body = (await (await onRequestGet({ env, request: getRequest() })).json()) as SupportBody

    expect(body.support.coverage).toBeNull()
    expect([...cache.values()].every((row) => row.payload === '')).toBe(true)
  })

  it('rate limits support reads per client', async () => {
    const { db } = createFakeDatabase({ counterOverride: 31 })
    mockHealthyStripe()

    const response = await onRequestGet({ env: createEnv(db), request: getRequest() })

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rate limits checkout creation before calling Stripe', async () => {
    const { db } = createFakeDatabase({ counterOverride: 11 })

    const response = await onRequestPost({
      env: createEnv(db),
      request: new Request('https://gatelet.test/api/support', {
        method: 'POST',
        body: JSON.stringify({ mode: 'monthly' }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
      }),
    })
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(payload).toMatchObject({ ok: false, error: 'rate_limited' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
