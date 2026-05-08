import { describe, expect, it, vi } from 'vitest'

import { deleteExpiredGates, type GateletDatabase } from '../../lib/gates'

function createStatement(query: string) {
  return {
    query,
    bind: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    run: vi.fn(),
  }
}

describe('deleteExpiredGates', () => {
  it('excludes admin permanent gates from expiry and inactivity cleanup', async () => {
    const statements: Array<{ query: string }> = []
    const db = {
      prepare: vi.fn((query: string) => {
        const statement = createStatement(query)
        statements.push(statement)
        return statement
      }),
      batch: vi.fn(async (batchStatements: unknown[]) => batchStatements),
    } as unknown as GateletDatabase

    await deleteExpiredGates(db)

    expect(statements).toHaveLength(3)
    for (const statement of statements) {
      expect(statement.query).toContain('is_admin_permanent = 0')
    }
  })
})