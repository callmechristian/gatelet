import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateRecord, GateletDatabase, GateletEnv } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    checkFailedUnlockRateLimit: vi.fn(),
    deleteExpiredGates: vi.fn(),
    findGateBySlug: vi.fn(),
    getGateLinks: vi.fn(),
    logAccessEvent: vi.fn(),
    normalizeSlug: vi.fn(),
    readJsonBody: vi.fn(),
    shouldRedirectAfterFailedVerification: vi.fn(),
    verifyPassword: vi.fn(),
    verifyTurnstile: vi.fn(),
  }
})

import * as gates from '../../lib/gates'
import { onRequestPost } from '../../functions/api/gates/[slug]/unlock'

const database = {} as GateletDatabase

const captchaGate: GateRecord = {
  id: 'gate-1',
  slug: 'demo',
  mode: 'captcha',
  passAction: 'reveal',
  passwordHash: null,
  status: 'active',
  linkCount: 1,
  expiresAt: null,
}

const passwordGate: GateRecord = {
  id: 'gate-1',
  slug: 'demo',
  mode: 'password',
  passAction: 'reveal',
  passwordHash: 'stored-hash',
  status: 'active',
  linkCount: 1,
  expiresAt: null,
}

function createRequest() {
  return new Request('https://gatelet.test/api/gates/demo/unlock', {
    method: 'POST',
    headers: {
      'cf-connecting-ip': '203.0.113.10',
      'content-type': 'application/json',
    },
  })
}

function createContext(envOverrides: Partial<GateletEnv> = {}) {
  return {
    env: {
      GATELET_DB: database,
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      ...envOverrides,
    },
    params: {
      slug: 'demo',
    },
    request: createRequest(),
  }
}

describe('onRequestPost unlock failures', () => {
  beforeEach(() => {
    vi.resetAllMocks()

    vi.mocked(gates.checkFailedUnlockRateLimit).mockResolvedValue({
      limited: false,
      retryAfterSeconds: 60,
    })
    vi.mocked(gates.deleteExpiredGates).mockResolvedValue(undefined)
    vi.mocked(gates.findGateBySlug).mockResolvedValue(captchaGate)
    vi.mocked(gates.getGateLinks).mockResolvedValue(['https://example.test/destination'])
    vi.mocked(gates.logAccessEvent).mockResolvedValue(undefined)
    vi.mocked(gates.normalizeSlug).mockImplementation((value) => value)
    vi.mocked(gates.readJsonBody).mockResolvedValue({ captchaToken: 'bad-token' })
    vi.mocked(gates.shouldRedirectAfterFailedVerification).mockResolvedValue(false)
    vi.mocked(gates.verifyPassword).mockResolvedValue(false)
    vi.mocked(gates.verifyTurnstile).mockResolvedValue(false)
  })

  it('does not include a redirect before the third consecutive captcha failure', async () => {
    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload).toEqual({
      ok: false,
      error: 'captcha_invalid',
      message: 'CAPTCHA verification failed.',
    })
  })

  it('includes a redirect after the third consecutive captcha failure', async () => {
    vi.mocked(gates.shouldRedirectAfterFailedVerification).mockResolvedValue(true)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload).toEqual({
      ok: false,
      error: 'captcha_invalid',
      message: 'CAPTCHA verification failed.',
      redirectUrl: 'https://gatelet.test/denied',
    })
  })

  it('includes a redirect after the third consecutive password failure', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({ password: 'wrong-password' })
    vi.mocked(gates.shouldRedirectAfterFailedVerification).mockResolvedValue(true)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload).toEqual({
      ok: false,
      error: 'invalid_password',
      message: 'Invalid password.',
      redirectUrl: 'https://gatelet.test/denied',
    })
    expect(gates.verifyTurnstile).not.toHaveBeenCalled()
  })

  it('does not include a redirect on rate limiting before the threshold is reached', async () => {
    vi.mocked(gates.checkFailedUnlockRateLimit).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 90,
    })

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('90')
    expect(payload).toEqual({
      ok: false,
      error: 'rate_limited',
      message: 'Too many failed attempts for this gate. Try again later.',
    })
    expect(gates.readJsonBody).not.toHaveBeenCalled()
  })

  it('includes a redirect on rate limiting once the threshold is reached', async () => {
    vi.mocked(gates.checkFailedUnlockRateLimit).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 90,
    })
    vi.mocked(gates.shouldRedirectAfterFailedVerification).mockResolvedValue(true)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('90')
    expect(payload).toEqual({
      ok: false,
      error: 'rate_limited',
      message: 'Too many failed attempts for this gate. Try again later.',
      redirectUrl: 'https://gatelet.test/denied',
    })
  })
})