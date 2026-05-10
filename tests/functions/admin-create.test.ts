import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateletDatabase, GateletEnv } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    deleteExpiredGates: vi.fn(),
    hashPassword: vi.fn(),
    logAccessEvent: vi.fn(),
    readJsonBody: vi.fn(),
  }
})

import * as gates from '../../lib/gates'
import { onRequestPost } from '../../functions/api/gates/admin'

function createStatement() {
  return {
    bind: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    run: vi.fn(),
  }
}

function createDatabase() {
  const selectStatement = createStatement()
  selectStatement.bind.mockReturnValue(selectStatement)
  selectStatement.first.mockResolvedValue(null)

  const insertStatement = createStatement()
  insertStatement.bind.mockReturnValue(insertStatement)

  const linkStatements: Array<ReturnType<typeof createStatement>> = []

  const db = {
    prepare: vi.fn((query: string) => {
      if (query.includes('SELECT id FROM gates WHERE slug = ? LIMIT 1')) {
        return selectStatement
      }

      if (query.includes('INSERT INTO gates')) {
        return insertStatement
      }

      const statement = createStatement()
      statement.bind.mockReturnValue(statement)
      linkStatements.push(statement)
      return statement
    }),
    batch: vi.fn(async (statements: unknown[]) => statements),
  } as unknown as GateletDatabase

  return {
    db,
    selectStatement,
    insertStatement,
    linkStatements,
  }
}

function createRequest(headers: HeadersInit = {}) {
  return new Request('https://gatelet.test/api/gates/admin', {
    method: 'POST',
    headers,
  })
}

function createContext(db: GateletDatabase, envOverrides: Partial<GateletEnv> = {}, headers: HeadersInit = {}) {
  return {
    env: {
      GATELET_ADMIN_API_KEY: 'admin-secret',
      GATELET_DB: db,
      ...envOverrides,
    },
    request: createRequest(headers),
  }
}

describe('onRequestPost admin gate creation', () => {
  beforeEach(() => {
    vi.resetAllMocks()

    vi.mocked(gates.deleteExpiredGates).mockResolvedValue(undefined)
    vi.mocked(gates.hashPassword).mockResolvedValue('hashed-password')
    vi.mocked(gates.logAccessEvent).mockResolvedValue(undefined)
    vi.mocked(gates.readJsonBody).mockResolvedValue({
      slug: 'evergreen',
      mode: 'password',
      passAction: 'reveal',
      password: 'secret-password',
      links: ['https://example.test/evergreen'],
    })
  })

  it('rejects requests without the admin key', async () => {
    const { db } = createDatabase()

    const response = await onRequestPost(createContext(db))
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(403)
    expect(payload).toEqual({
      ok: false,
      error: 'admin_forbidden',
      message: 'Admin gate creation is not allowed.',
    })
  })

  it('creates a true permanent admin gate with a valid bearer token', async () => {
    const { db, insertStatement } = createDatabase()

    const response = await onRequestPost(
      createContext(db, {}, { authorization: 'Bearer admin-secret' }),
    )
    const payload = (await response.json()) as {
      ok: true
      gate: {
        slug: string
        retentionDays: number | null
        expiresAt: string | null
        url: string
      }
    }

    expect(response.status).toBe(201)
    expect(payload.gate).toMatchObject({
      slug: 'evergreen',
      retentionDays: null,
      expiresAt: null,
      url: 'https://gatelet.test/evergreen',
    })
    expect(insertStatement.bind).toHaveBeenCalledWith(
      expect.any(String),
      'evergreen',
      'password',
      'reveal',
      'hashed-password',
      1,
    )
  })

  it('also accepts the x-gatelet-admin-key header', async () => {
    const { db } = createDatabase()

    const response = await onRequestPost(
      createContext(db, {}, { 'x-gatelet-admin-key': 'admin-secret' }),
    )

    expect(response.status).toBe(201)
  })

  it('still allows immediate redirect for admin-created gates', async () => {
    const { db, insertStatement } = createDatabase()

    vi.mocked(gates.readJsonBody).mockResolvedValue({
      slug: 'ops-redirect',
      mode: 'captcha',
      passAction: 'redirect',
      links: ['https://example.test/ops-redirect'],
    })

    const response = await onRequestPost(
      createContext(db, {}, { authorization: 'Bearer admin-secret' }),
    )
    const payload = (await response.json()) as {
      ok: true
      gate: {
        passAction: string
      }
    }

    expect(response.status).toBe(201)
    expect(payload.gate.passAction).toBe('redirect')
    expect(insertStatement.bind).toHaveBeenCalledWith(
      expect.any(String),
      'ops-redirect',
      'captcha',
      'redirect',
      null,
      1,
    )
  })
})