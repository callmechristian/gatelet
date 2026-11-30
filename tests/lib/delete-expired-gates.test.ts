import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  deleteExpiredGateBySlug,
  deleteExpiredGates,
  runCleanupIfDue,
  type GateletDatabase,
} from '../../lib/gates'

type MockStatement = {
  query: string
  bindings: unknown[]
  bind: (...values: unknown[]) => MockStatement
  first: () => Promise<unknown>
  all: () => Promise<{ results: unknown[] }>
  run: () => Promise<unknown>
}

function createDatabase(options: { marker?: string | null; claimSucceeds?: boolean } = {}) {
  const statements: MockStatement[] = []
  const batches: MockStatement[][] = []
  const { marker = null, claimSucceeds = true } = options

  const db = {
    prepare: vi.fn((query: string) => {
      const statement: MockStatement = {
        query,
        bindings: [],
        bind(...values: unknown[]) {
          this.bindings = values
          return this
        },
        async first() {
          if (query.includes('SELECT value FROM maintenance_state')) {
            return marker === null ? null : { value: marker }
          }

          if (query.includes('INSERT INTO maintenance_state')) {
            return claimSucceeds ? { key: 'last_cleanup' } : null
          }

          return null
        },
        async all() {
          return { results: [] }
        },
        async run() {
          return {}
        },
      }
      statements.push(statement)
      return statement
    }),
    batch: vi.fn(async (batch: unknown[]) => {
      batches.push(batch as MockStatement[])
      return batch
    }),
  } as unknown as GateletDatabase

  return { db, statements, batches }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('deleteExpiredGates', () => {
  it('excludes admin permanent gates from expiry and inactivity cleanup', async () => {
    const { db, batches } = createDatabase()

    await deleteExpiredGates(db)

    const [batch] = batches
    const gateStatements = batch.slice(0, 3)

    expect(gateStatements.map((statement) => statement.query)).toEqual([
      expect.stringContaining('DELETE FROM gate_links'),
      expect.stringContaining('DELETE FROM access_events'),
      expect.stringContaining('DELETE FROM gates'),
    ])
    for (const statement of gateStatements) {
      expect(statement.query).toContain('is_admin_permanent = 0')
    }
  })

  it('also prunes stale challenges, create attempts, old events, counters and support cache', async () => {
    const { db, batches } = createDatabase()

    await deleteExpiredGates(db, { GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES: '120' })

    const queries = batches[0].map((statement) => statement.query).join('\n')

    expect(queries).toContain('DELETE FROM gate_unlock_challenges')
    expect(queries).toContain('DELETE FROM create_attempts')
    expect(queries).toContain('DELETE FROM request_counters')
    expect(queries).toContain('DELETE FROM support_cache')
    expect(queries).toMatch(/DELETE FROM access_events\s+WHERE created_at </)

    const createAttempts = batches[0].find((statement) =>
      statement.query.includes('DELETE FROM create_attempts'),
    )

    // Never prunes inside the configured rate limit window; keeps at least a day.
    expect(createAttempts?.bindings).toEqual(['-1440 minutes'])
  })
})

describe('runCleanupIfDue', () => {
  it('runs cleanup when no marker exists and claims the run', async () => {
    const { db, batches } = createDatabase()

    await expect(runCleanupIfDue(db, {})).resolves.toBe(true)
    expect(batches).toHaveLength(1)
  })

  it('skips cleanup without writing while the last run is recent', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))
    const nowSeconds = Math.floor(Date.now() / 1000)
    const { db, statements, batches } = createDatabase({ marker: String(nowSeconds - 60) })

    await expect(runCleanupIfDue(db, {})).resolves.toBe(false)
    expect(batches).toHaveLength(0)
    expect(statements.some((statement) => statement.query.includes('INSERT'))).toBe(false)
  })

  it('runs again once the configured interval has passed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-14T12:00:00Z'))
    const nowSeconds = Math.floor(Date.now() / 1000)
    const { db, batches } = createDatabase({ marker: String(nowSeconds - 5 * 60) })

    await expect(
      runCleanupIfDue(db, { GATELET_CLEANUP_INTERVAL_MINUTES: '5' }),
    ).resolves.toBe(true)
    expect(batches).toHaveLength(1)
  })

  it('does nothing when another request already claimed the run', async () => {
    const { db, batches } = createDatabase({ marker: '0', claimSucceeds: false })

    await expect(runCleanupIfDue(db, {})).resolves.toBe(false)
    expect(batches).toHaveLength(0)
  })

  it('never throws, even when the cleanup tables are missing', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const db = {
      prepare: vi.fn(() => {
        throw new Error('no such table: maintenance_state')
      }),
      batch: vi.fn(),
    } as unknown as GateletDatabase

    await expect(runCleanupIfDue(db, {})).resolves.toBe(false)
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})

describe('deleteExpiredGateBySlug', () => {
  it('only deletes the expired non-permanent gate that owns the slug', async () => {
    const { db, batches } = createDatabase()

    await deleteExpiredGateBySlug(db, 'my-slug')

    expect(batches[0]).toHaveLength(4)
    for (const statement of batches[0]) {
      expect(statement.query).toContain('is_admin_permanent = 0')
      expect(statement.query).toContain('expires_at <= CURRENT_TIMESTAMP')
      expect(statement.bindings).toEqual(['my-slug'])
    }
  })
})
