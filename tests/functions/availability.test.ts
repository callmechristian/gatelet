import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateletDatabase } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    checkRequestRateLimit: vi.fn(),
    findGateBySlug: vi.fn(),
    runCleanupIfDue: vi.fn(),
  }
})

import * as gates from '../../lib/gates'
import { onRequestGet } from '../../functions/api/gates/[slug]/availability'

const database = {} as GateletDatabase

function createContext(slug = 'my-path') {
  return {
    env: { GATELET_DB: database },
    request: new Request(`https://gatelet.test/api/gates/${slug}/availability`, {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
    }),
    params: { slug },
  }
}

describe('onRequestGet slug availability', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(gates.checkRequestRateLimit).mockResolvedValue({
      limited: false,
      retryAfterSeconds: 60,
    })
    vi.mocked(gates.runCleanupIfDue).mockResolvedValue(false)
    vi.mocked(gates.findGateBySlug).mockResolvedValue(null)
  })

  it('reports an unused path as available', async () => {
    const response = await onRequestGet(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(payload).toEqual({
      ok: true,
      availability: { available: true, message: 'Path available.' },
    })
    expect(gates.checkRequestRateLimit).toHaveBeenCalledWith(
      database,
      expect.any(Request),
      expect.any(Object),
      'availability',
    )
  })

  it('rate limits availability checks before touching the gates table', async () => {
    vi.mocked(gates.checkRequestRateLimit).mockResolvedValue({
      limited: true,
      retryAfterSeconds: 17,
    })

    const response = await onRequestGet(createContext())
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('17')
    expect(payload).toMatchObject({ ok: false, error: 'rate_limited' })
    expect(gates.findGateBySlug).not.toHaveBeenCalled()
    expect(gates.runCleanupIfDue).not.toHaveBeenCalled()
  })
})
