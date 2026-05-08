import { describe, expect, it, vi } from 'vitest'

import {
  shouldRedirectAfterFailedVerification,
  type GateletDatabase,
} from '../../lib/gates'

type AccessEventType = 'fail' | 'pass' | 'reveal'

function createDatabase(eventTypes: AccessEventType[]) {
  const statement = {
    bind: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    run: vi.fn(),
  }

  statement.bind.mockReturnValue(statement)
  statement.first.mockResolvedValue(null)
  statement.all.mockResolvedValue({
    results: eventTypes.map((eventType) => ({ event_type: eventType })),
  })
  statement.run.mockResolvedValue({})

  const db = {
    prepare: vi.fn(() => statement),
    batch: vi.fn(async () => []),
  } as unknown as GateletDatabase

  return {
    db,
    statement,
  }
}

function createRequest(headers: HeadersInit = {}) {
  return new Request('https://gatelet.test/api/gates/demo/unlock', {
    headers,
  })
}

describe('shouldRedirectAfterFailedVerification', () => {
  it('returns false when fewer than three failed attempts exist', async () => {
    const { db, statement } = createDatabase(['fail', 'fail'])

    const result = await shouldRedirectAfterFailedVerification(
      db,
      'gate-1',
      createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
    )

    expect(result).toBe(false)
    expect(statement.bind).toHaveBeenCalledWith('gate-1', expect.any(String), 3)
  })

  it('returns true after three consecutive failed attempts', async () => {
    const { db } = createDatabase(['fail', 'fail', 'fail'])

    const result = await shouldRedirectAfterFailedVerification(
      db,
      'gate-1',
      createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
    )

    expect(result).toBe(true)
  })

  it('returns false when a successful unlock breaks the failure streak', async () => {
    const { db } = createDatabase(['fail', 'reveal', 'fail'])

    const result = await shouldRedirectAfterFailedVerification(
      db,
      'gate-1',
      createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
    )

    expect(result).toBe(false)
  })

  it('returns false when the request cannot be fingerprinted', async () => {
    const { db } = createDatabase(['fail', 'fail', 'fail'])

    const result = await shouldRedirectAfterFailedVerification(
      db,
      'gate-1',
      createRequest(),
    )

    expect(result).toBe(false)
  })
})