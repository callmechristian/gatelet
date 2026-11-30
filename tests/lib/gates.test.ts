import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  checkFailedUnlockRateLimit,
  checkGateFailureLockout,
  checkRequestRateLimit,
  normalizeClientIp,
  recordGatePasswordFailure,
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

describe('normalizeClientIp', () => {
  it('leaves IPv4 addresses alone', () => {
    expect(normalizeClientIp('203.0.113.10')).toBe('203.0.113.10')
  })

  it('maps every address inside one IPv6 /64 to the same value', () => {
    const first = normalizeClientIp('2001:db8:aaaa:bbbb:1:2:3:4')
    const second = normalizeClientIp('2001:DB8:aaaa:bbbb::ffff')
    const compressed = normalizeClientIp('2001:db8:aaaa:bbbb::')

    expect(first).toBe(second)
    expect(first).toBe(compressed)
    expect(first).toBe('v6/64:2001:db8:aaaa:bbbb')
  })

  it('keeps different /64 networks apart', () => {
    expect(normalizeClientIp('2001:db8:aaaa:bbbb::1')).not.toBe(
      normalizeClientIp('2001:db8:aaaa:bbbc::1'),
    )
    expect(normalizeClientIp('2001:db8::1')).toBe('v6/64:2001:db8:0:0')
  })

  it('treats IPv4-mapped IPv6 addresses as the IPv4 address', () => {
    expect(normalizeClientIp('::ffff:203.0.113.10')).toBe('203.0.113.10')
    expect(normalizeClientIp('::ffff:cb00:710a')).toBe('203.0.113.10')
  })

  it('falls back to the raw value for malformed input', () => {
    expect(normalizeClientIp('2001:db8::1::2')).toBe('2001:db8::1::2')
    expect(normalizeClientIp('not:an:ip')).toBe('not:an:ip')
  })
})

describe('per-client failure limit with IPv6', () => {
  it('counts failures from different addresses in one /64 against the same client', async () => {
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ total: 0 })

    await checkFailedUnlockRateLimit(
      db,
      'gate-1',
      createRequest({ 'cf-connecting-ip': '2001:db8:1:2:aaaa::1' }),
      {},
    )
    await checkFailedUnlockRateLimit(
      db,
      'gate-1',
      createRequest({ 'cf-connecting-ip': '2001:db8:1:2:bbbb::9' }),
      {},
    )

    const [firstCall, secondCall] = statement.bind.mock.calls

    expect(firstCall[1]).toBe(secondCall[1])
  })
})

describe('checkGateFailureLockout', () => {
  it('locks a gate once wrong passwords from all clients reach the cap in the window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:10:00Z'))
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 100 })

    const result = await checkGateFailureLockout(db, 'gate-1', {})

    expect(result).toEqual({ limited: true, retryAfterSeconds: 3000 })
    expect(statement.bind).toHaveBeenCalledWith(
      'gate_pw_fail:gate-1',
      Math.floor(Date.parse('2026-05-14T12:00:00Z') / 1000),
    )
    vi.useRealTimers()
  })

  it('stays open below the cap and when no failures were counted', async () => {
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 99 })

    await expect(checkGateFailureLockout(db, 'gate-1', {})).resolves.toMatchObject({
      limited: false,
    })

    statement.first.mockResolvedValue(null)
    await expect(checkGateFailureLockout(db, 'gate-1', {})).resolves.toMatchObject({
      limited: false,
    })
  })

  it('never counts access_events, so bad CAPTCHA and self-reported answers cannot lock it', async () => {
    const { db } = createDatabase([])

    await checkGateFailureLockout(db, 'gate-1', {})

    const queries = vi.mocked(db.prepare).mock.calls.map(([query]) => query)

    expect(queries.join('\n')).not.toContain('access_events')
    expect(queries.join('\n')).toContain('request_counters')
  })

  it('is configurable and can be disabled with 0', async () => {
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 5 })

    await expect(
      checkGateFailureLockout(db, 'gate-1', {
        GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX: '5',
        GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES: '10',
      }),
    ).resolves.toMatchObject({ limited: true })

    statement.first.mockClear()
    await expect(
      checkGateFailureLockout(db, 'gate-1', { GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX: '0' }),
    ).resolves.toMatchObject({ limited: false })
    expect(statement.first).not.toHaveBeenCalled()
  })

  it('fails open when the counter table is unavailable', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { db, statement } = createDatabase([])
    statement.first.mockRejectedValue(new Error('no such table: request_counters'))

    await expect(checkGateFailureLockout(db, 'gate-1', {})).resolves.toMatchObject({
      limited: false,
    })
    errorSpy.mockRestore()
  })
})

describe('recordGatePasswordFailure', () => {
  it('increments the per-gate counter in the current window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:10:00Z'))
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 1 })

    await recordGatePasswordFailure(db, 'gate-1', {})

    expect(vi.mocked(db.prepare).mock.calls[0][0]).toContain('INSERT INTO request_counters')
    expect(statement.bind).toHaveBeenCalledWith(
      'gate_pw_fail:gate-1',
      Math.floor(Date.parse('2026-05-14T12:00:00Z') / 1000),
    )
    vi.useRealTimers()
  })

  it('does nothing when the lockout is disabled', async () => {
    const { db } = createDatabase([])

    await recordGatePasswordFailure(db, 'gate-1', { GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX: '0' })

    expect(db.prepare).not.toHaveBeenCalled()
  })
})

describe('checkRequestRateLimit', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('allows requests up to the limit and refuses the next one', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:20Z'))
    const { db, statement } = createDatabase([])
    const request = createRequest({ 'cf-connecting-ip': '203.0.113.10' })
    const env = { GATELET_LOOKUP_RATE_LIMIT_MAX: '3' }

    // read says 2 already counted, the upsert makes it 3 (still allowed)
    statement.first.mockResolvedValueOnce({ hits: 2 }).mockResolvedValueOnce({ hits: 3 })
    await expect(checkRequestRateLimit(db, request, env, 'lookup')).resolves.toEqual({
      limited: false,
      retryAfterSeconds: 40,
    })

    // a concurrent request raced past the read: the upsert total exceeds the max
    statement.first.mockResolvedValueOnce({ hits: 2 }).mockResolvedValueOnce({ hits: 4 })
    await expect(checkRequestRateLimit(db, request, env, 'lookup')).resolves.toEqual({
      limited: true,
      retryAfterSeconds: 40,
    })

    const windowStart = Math.floor(Date.parse('2026-05-14T12:00:00Z') / 1000)
    expect(statement.bind).toHaveBeenCalledWith(expect.stringMatching(/^lookup:/), windowStart)
  })

  it('refuses a client that is already over the limit without writing', async () => {
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 3 })

    const result = await checkRequestRateLimit(
      db,
      createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
      { GATELET_LOOKUP_RATE_LIMIT_MAX: '3' },
      'lookup',
    )

    expect(result.limited).toBe(true)
    expect(db.prepare).toHaveBeenCalledTimes(1)
    expect(vi.mocked(db.prepare).mock.calls[0][0]).toContain('SELECT hits')
    expect(statement.run).not.toHaveBeenCalled()
  })

  it('defaults the lookup limit to 300 per minute and availability to 60', async () => {
    const { db, statement } = createDatabase([])
    const request = createRequest({ 'cf-connecting-ip': '203.0.113.10' })

    statement.first.mockResolvedValue({ hits: 299 })
    await expect(checkRequestRateLimit(db, request, {}, 'lookup')).resolves.toMatchObject({
      limited: false,
    })
    statement.first.mockResolvedValue({ hits: 300 })
    await expect(checkRequestRateLimit(db, request, {}, 'lookup')).resolves.toMatchObject({
      limited: true,
    })
    statement.first.mockResolvedValue({ hits: 60 })
    await expect(checkRequestRateLimit(db, request, {}, 'availability')).resolves.toMatchObject({
      limited: true,
    })
  })

  it('keeps separate counters per scope and shares one counter across an IPv6 /64', async () => {
    const { db, statement } = createDatabase([])
    statement.first.mockResolvedValue({ hits: 0 })

    await checkRequestRateLimit(
      db,
      createRequest({ 'cf-connecting-ip': '2001:db8:1:2::1' }),
      {},
      'lookup',
    )
    await checkRequestRateLimit(
      db,
      createRequest({ 'cf-connecting-ip': '2001:db8:1:2:ffff::2' }),
      {},
      'lookup',
    )
    await checkRequestRateLimit(
      db,
      createRequest({ 'cf-connecting-ip': '2001:db8:1:2::1' }),
      {},
      'availability',
    )

    const keys = statement.bind.mock.calls.map((call) => call[0] as string)

    expect(keys[0]).toBe(keys[2])
    expect(keys[4]).not.toBe(keys[0])
    expect(keys[4]).toMatch(/^availability:/)
  })

  it('can be disabled with 0 and skips the database entirely', async () => {
    const { db, statement } = createDatabase([])

    await expect(
      checkRequestRateLimit(
        db,
        createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
        { GATELET_AVAILABILITY_RATE_LIMIT_MAX: '0' },
        'availability',
      ),
    ).resolves.toMatchObject({ limited: false })
    expect(statement.first).not.toHaveBeenCalled()
  })

  it('fails open when the counter table is unavailable', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { db, statement } = createDatabase([])
    statement.first.mockRejectedValue(new Error('no such table: request_counters'))

    await expect(
      checkRequestRateLimit(
        db,
        createRequest({ 'cf-connecting-ip': '203.0.113.10' }),
        {},
        'lookup',
      ),
    ).resolves.toMatchObject({ limited: false })
    errorSpy.mockRestore()
  })
})
