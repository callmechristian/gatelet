import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateRecord, GateletDatabase, GateletEnv } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    checkRequestRateLimit: vi.fn(),
    runCleanupIfDue: vi.fn(),
    findGateBySlug: vi.fn(),
    issueGateUnlockChallenge: vi.fn(),
    normalizeSlug: vi.fn(),
  }
})

import * as gates from '../../lib/gates'
import { onRequestGet } from '../../functions/api/gates/[slug]'

const database = {} as GateletDatabase

const gate: GateRecord = {
  id: 'gate-1',
  slug: 'demo',
  mode: 'captcha_password',
  passAction: 'reveal',
  passwordHash: 'stored-hash',
  status: 'active',
  linkCount: 1,
  expiresAt: null,
}

function createContext(envOverrides: Partial<GateletEnv> = {}) {
  return {
    env: {
      GATELET_DB: database,
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      TURNSTILE_SITE_KEY: 'turnstile-site-key',
      ...envOverrides,
    },
    request: new Request('https://gatelet.test/api/gates/demo', {
      headers: {
        'cf-connecting-ip': '203.0.113.10',
      },
    }),
    params: {
      slug: 'demo',
    },
  }
}

describe('onRequestGet gate lookup', () => {
  beforeEach(() => {
    vi.resetAllMocks()

    vi.mocked(gates.checkRequestRateLimit).mockResolvedValue({
      limited: false,
      retryAfterSeconds: 60,
    })
    vi.mocked(gates.runCleanupIfDue).mockResolvedValue(false)
    vi.mocked(gates.findGateBySlug).mockResolvedValue(gate)
    vi.mocked(gates.issueGateUnlockChallenge).mockResolvedValue({
      id: 'challenge-1',
      prompt: 'Are you an AI?',
      options: ['Yes', 'No'],
    })
    vi.mocked(gates.normalizeSlug).mockImplementation((value) => value)
  })

  it('returns a fresh server-issued anti-bot challenge with the gate payload', async () => {
    const response = await onRequestGet(createContext())
    const payload = (await response.json()) as {
      ok: true
      gate: Record<string, unknown>
    }

    expect(response.status).toBe(200)
    expect(payload.gate).toMatchObject({
      slug: 'demo',
      requiresPassword: true,
      requiresCaptcha: true,
      captchaConfigured: true,
      captchaSiteKey: 'turnstile-site-key',
      aiChallenge: {
        id: 'challenge-1',
        prompt: 'Are you an AI?',
        options: ['Yes', 'No'],
      },
    })
    expect(gates.issueGateUnlockChallenge).toHaveBeenCalledWith(
      database,
      'gate-1',
      expect.any(Request),
    )
  })

  it('rate limits lookups before cleanup, gate lookup or any challenge write', async () => {
    vi.mocked(gates.checkRequestRateLimit).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 42,
    })

    const response = await onRequestGet(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('42')
    expect(payload).toMatchObject({ ok: false, error: 'rate_limited' })
    expect(gates.checkRequestRateLimit).toHaveBeenCalledWith(
      database,
      expect.any(Request),
      expect.any(Object),
      'lookup',
    )
    expect(gates.runCleanupIfDue).not.toHaveBeenCalled()
    expect(gates.findGateBySlug).not.toHaveBeenCalled()
    expect(gates.issueGateUnlockChallenge).not.toHaveBeenCalled()
  })
})
