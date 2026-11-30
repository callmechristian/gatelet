import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateRecord, GateletDatabase, GateletEnv } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    checkFailedUnlockRateLimit: vi.fn(),
    checkGateFailureLockout: vi.fn(),
    runCleanupIfDue: vi.fn(),
    findGateBySlug: vi.fn(),
    getGateLinks: vi.fn(),
    issueGateUnlockChallenge: vi.fn(),
    logAccessEvent: vi.fn(),
    normalizeSlug: vi.fn(),
    readJsonBody: vi.fn(),
    recordGatePasswordFailure: vi.fn(),
    shouldRedirectAfterFailedVerification: vi.fn(),
    verifyGateUnlockChallenge: vi.fn(),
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

const refreshChallenge = {
  id: 'challenge-2',
  prompt: 'Are you an AI?',
  options: ['Yes', 'No'],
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
    vi.mocked(gates.checkGateFailureLockout).mockResolvedValue({
      limited: false,
      retryAfterSeconds: 3600,
    })
    vi.mocked(gates.recordGatePasswordFailure).mockResolvedValue(undefined)
    vi.mocked(gates.runCleanupIfDue).mockResolvedValue(false)
    vi.mocked(gates.findGateBySlug).mockResolvedValue(captchaGate)
    vi.mocked(gates.getGateLinks).mockResolvedValue(['https://example.test/destination'])
    vi.mocked(gates.issueGateUnlockChallenge).mockResolvedValue(refreshChallenge)
    vi.mocked(gates.logAccessEvent).mockResolvedValue(undefined)
    vi.mocked(gates.normalizeSlug).mockImplementation((value) => value)
    vi.mocked(gates.readJsonBody).mockResolvedValue({ captchaToken: 'bad-token' })
    vi.mocked(gates.shouldRedirectAfterFailedVerification).mockResolvedValue(false)
    vi.mocked(gates.verifyGateUnlockChallenge).mockResolvedValue(true)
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

  it('locks a password gate for everyone once its total failures hit the cap', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.checkGateFailureLockout).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 3600,
    })

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('3600')
    expect(payload).toEqual({
      ok: false,
      error: 'rate_limited',
      message: 'Too many failed attempts for this gate. Try again later.',
    })
    expect(gates.checkGateFailureLockout).toHaveBeenCalledWith(
      database,
      'gate-1',
      expect.any(Object),
    )
    expect(gates.readJsonBody).not.toHaveBeenCalled()
    expect(gates.verifyPassword).not.toHaveBeenCalled()
  })

  it('counts wrong passwords toward the gate lockout', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({ password: 'wrong-password' })

    const response = await onRequestPost(createContext())

    expect(response.status).toBe(401)
    expect(gates.recordGatePasswordFailure).toHaveBeenCalledTimes(1)
    expect(gates.recordGatePasswordFailure).toHaveBeenCalledWith(
      database,
      'gate-1',
      expect.any(Object),
    )
  })

  it('does not count self-reported AI answers toward the gate lockout', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      challengeId: 'challenge-1',
      challengeAnswer: 'Yes',
    })

    const response = await onRequestPost(createContext())

    expect(response.status).toBe(401)
    // still feeds the per-client limit and the denied-page redirect
    expect(gates.logAccessEvent).toHaveBeenCalledWith(
      database,
      'gate-1',
      'fail',
      expect.any(Request),
    )
    expect(gates.recordGatePasswordFailure).not.toHaveBeenCalled()
  })

  it('does not count bad CAPTCHA tokens toward the gate lockout, even on password gates', async () => {
    const captchaPasswordGate: GateRecord = { ...passwordGate, mode: 'captcha_password' }

    vi.mocked(gates.findGateBySlug).mockResolvedValue(captchaPasswordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      captchaToken: 'garbage',
      password: 'wrong-password',
    })
    vi.mocked(gates.verifyTurnstile).mockResolvedValue(false)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload.error).toBe('captcha_invalid')
    expect(gates.logAccessEvent).toHaveBeenCalledWith(
      database,
      'gate-1',
      'fail',
      expect.any(Request),
    )
    expect(gates.verifyPassword).not.toHaveBeenCalled()
    expect(gates.recordGatePasswordFailure).not.toHaveBeenCalled()
  })

  it('does not apply the password-guessing lockout to captcha-only gates', async () => {
    vi.mocked(gates.checkGateFailureLockout).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 3600,
    })

    const response = await onRequestPost(createContext())

    expect(response.status).toBe(401)
    expect(gates.checkGateFailureLockout).not.toHaveBeenCalled()
  })

  it('requires the anti-bot challenge before unlocking', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({ password: 'correct-password' })
    vi.mocked(gates.verifyPassword).mockResolvedValue(true)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(400)
    expect(payload).toEqual({
      ok: false,
      error: 'challenge_required',
      message: 'Answer the anti-bot question before unlocking.',
      challenge: refreshChallenge,
    })
    expect(gates.verifyGateUnlockChallenge).not.toHaveBeenCalled()
  })

  it('refreshes the anti-bot challenge after a wrong answer', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      password: 'correct-password',
      challengeId: 'challenge-1',
      challengeAnswer: 'crawler',
    })
    vi.mocked(gates.verifyPassword).mockResolvedValue(true)
    vi.mocked(gates.verifyGateUnlockChallenge).mockResolvedValue(false)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload).toEqual({
      ok: false,
      error: 'challenge_invalid',
      message: 'That answer missed the anti-bot prompt. Try the fresh one below.',
      challenge: refreshChallenge,
    })
  })

  it('sends self-reported AI traffic straight to the denied page', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      challengeId: 'challenge-1',
      challengeAnswer: 'Yes',
    })

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(401)
    expect(payload).toEqual({
      ok: false,
      error: 'ai_self_reported',
      message: 'Self-reported AI traffic is sent straight to the denied page.',
      redirectUrl: 'https://gatelet.test/denied',
    })
    expect(gates.logAccessEvent).toHaveBeenCalledWith(
      database,
      'gate-1',
      'fail',
      expect.any(Request),
    )
    expect(gates.verifyPassword).not.toHaveBeenCalled()
    expect(gates.verifyTurnstile).not.toHaveBeenCalled()
    expect(gates.verifyGateUnlockChallenge).not.toHaveBeenCalled()
  })

  it('reveals links after a valid anti-bot answer', async () => {
    vi.mocked(gates.findGateBySlug).mockResolvedValue(passwordGate)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      password: 'correct-password',
      challengeId: 'challenge-1',
      challengeAnswer: 'No',
    })
    vi.mocked(gates.verifyPassword).mockResolvedValue(true)
    vi.mocked(gates.verifyGateUnlockChallenge).mockResolvedValue(true)

    const response = await onRequestPost(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(payload).toEqual({
      ok: true,
      links: ['https://example.test/destination'],
    })
    expect(gates.logAccessEvent).toHaveBeenCalledWith(
      database,
      'gate-1',
      'reveal',
      expect.any(Request),
    )
  })
})