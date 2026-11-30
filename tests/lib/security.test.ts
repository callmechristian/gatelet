import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  isAdminApiRequestAuthorized,
  reserveCreateAttempt,
  verifyTurnstile,
  type GateletDatabase,
} from '../../lib/gates'

describe('isAdminApiRequestAuthorized', () => {
  const env = { GATELET_ADMIN_API_KEY: 'correct-horse-battery' }

  function request(headers: HeadersInit) {
    return new Request('https://gatelet.test/api/gates/admin', { method: 'POST', headers })
  }

  it('accepts the key as a bearer token or the admin header', () => {
    expect(
      isAdminApiRequestAuthorized(request({ authorization: 'Bearer correct-horse-battery' }), env),
    ).toBe(true)
    expect(
      isAdminApiRequestAuthorized(request({ 'x-gatelet-admin-key': 'correct-horse-battery' }), env),
    ).toBe(true)
  })

  it('rejects wrong, truncated, extended and missing keys', () => {
    for (const value of ['correct-horse-batter', 'correct-horse-battery!', 'x', '']) {
      expect(
        isAdminApiRequestAuthorized(request({ authorization: `Bearer ${value}` }), env),
      ).toBe(false)
      expect(isAdminApiRequestAuthorized(request({ 'x-gatelet-admin-key': value }), env)).toBe(
        false,
      )
    }

    expect(isAdminApiRequestAuthorized(request({}), env)).toBe(false)
  })

  it('is disabled when no key is configured', () => {
    expect(
      isAdminApiRequestAuthorized(request({ authorization: 'Bearer ' }), {}),
    ).toBe(false)
    expect(
      isAdminApiRequestAuthorized(request({ 'x-gatelet-admin-key': '' }), {
        GATELET_ADMIN_API_KEY: '   ',
      }),
    ).toBe(false)
  })
})

describe('reserveCreateAttempt', () => {
  function createDatabase(changes: number) {
    const statement = {
      query: '',
      bindings: [] as unknown[],
      bind: vi.fn((...values: unknown[]) => {
        statement.bindings = values
        return statement
      }),
      first: vi.fn(),
      all: vi.fn(),
      run: vi.fn(async () => ({ meta: { changes } })),
    }
    const db = {
      prepare: vi.fn((query: string) => {
        statement.query = query
        return statement
      }),
      batch: vi.fn(),
    } as unknown as GateletDatabase

    return { db, statement }
  }

  const request = new Request('https://gatelet.test/api/gates', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '203.0.113.10', 'user-agent': 'vitest' },
  })

  it('checks and records the attempt in one conditional INSERT', async () => {
    const { db, statement } = createDatabase(1)

    const result = await reserveCreateAttempt(db, request, {
      GATELET_CREATE_RATE_LIMIT_MAX: '4',
      GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES: '30',
    })

    expect(result).toEqual({ limited: false, retryAfterSeconds: 1800 })
    expect(db.prepare).toHaveBeenCalledTimes(1)
    expect(statement.query).toMatch(/INSERT INTO create_attempts[\s\S]*SELECT[\s\S]*WHERE \(/)
    expect(statement.query).toContain('SELECT COUNT(*)')
    expect(statement.bindings.slice(-2)).toEqual(['-30 minutes', 4])
  })

  it('reports limited when the conditional insert wrote nothing', async () => {
    const { db } = createDatabase(0)

    await expect(reserveCreateAttempt(db, request, {})).resolves.toMatchObject({ limited: true })
  })

  it('skips the database when the limit is disabled', async () => {
    const { db } = createDatabase(0)

    await expect(
      reserveCreateAttempt(db, request, { GATELET_CREATE_RATE_LIMIT_MAX: '0' }),
    ).resolves.toMatchObject({ limited: false })
    expect(db.prepare).not.toHaveBeenCalled()
  })
})

describe('verifyTurnstile hostname and action checks', () => {
  const fetchMock = vi.fn<typeof fetch>()

  function stubSiteverify(result: Record<string, unknown>) {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(Response.json(result))
    vi.stubGlobal('fetch', fetchMock)
  }

  const request = new Request('https://gatelet.app/api/gates/demo/unlock', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '203.0.113.10' },
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('accepts a token issued for this host and action', async () => {
    stubSiteverify({ success: true, hostname: 'gatelet.app', action: 'unlock' })

    await expect(verifyTurnstile('secret', 'token', request, 'unlock')).resolves.toBe(true)
  })

  it('rejects a token issued for another hostname', async () => {
    stubSiteverify({ success: true, hostname: 'evil.example', action: 'unlock' })

    await expect(verifyTurnstile('secret', 'token', request, 'unlock')).resolves.toBe(false)
  })

  it('rejects a token with no hostname in the verdict', async () => {
    stubSiteverify({ success: true })

    await expect(verifyTurnstile('secret', 'token', request)).resolves.toBe(false)
  })

  it('rejects a token issued for a different widget action', async () => {
    stubSiteverify({ success: true, hostname: 'gatelet.app', action: 'create' })

    await expect(verifyTurnstile('secret', 'token', request, 'unlock')).resolves.toBe(false)
  })

  it('does not check the action when none is expected', async () => {
    stubSiteverify({ success: true, hostname: 'GateLet.app' })

    await expect(verifyTurnstile('secret', 'token', request)).resolves.toBe(true)
  })

  it('still fails when Cloudflare says the token is invalid', async () => {
    stubSiteverify({ success: false, hostname: 'gatelet.app' })

    await expect(verifyTurnstile('secret', 'token', request)).resolves.toBe(false)
  })

  it('skips hostname and action checks for the documented dummy dev secrets', async () => {
    stubSiteverify({ success: true, hostname: 'example.com' })

    await expect(
      verifyTurnstile('1x0000000000000000000000000000000AA', 'token', request, 'unlock'),
    ).resolves.toBe(true)
  })
})
