import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateRecord, GateletDatabase, GateletEnv } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    deleteExpiredGates: vi.fn(),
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

    vi.mocked(gates.deleteExpiredGates).mockResolvedValue(undefined)
    vi.mocked(gates.findGateBySlug).mockResolvedValue(gate)
    vi.mocked(gates.issueGateUnlockChallenge).mockResolvedValue({
      id: 'challenge-1',
      prompt: 'Pick the only actual bird.',
      options: ['goose', 'webhook', 'spreadsheet'],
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
        prompt: 'Pick the only actual bird.',
        options: ['goose', 'webhook', 'spreadsheet'],
      },
    })
    expect(gates.issueGateUnlockChallenge).toHaveBeenCalledWith(
      database,
      'gate-1',
      expect.any(Request),
    )
  })
})