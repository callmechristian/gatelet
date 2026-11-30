import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GateletDatabase } from '../../lib/gates'

vi.mock('../../lib/gates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/gates')>()

  return {
    ...actual,
    runCleanupIfDue: vi.fn(),
  }
})

import * as gates from '../../lib/gates'
import { onRequestPost } from '../../functions/api/gates/index'

type MockStatement = {
  query: string
  bindings: unknown[]
  bind: (...values: unknown[]) => MockStatement
  first: <T = Record<string, unknown>>() => Promise<T | null>
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>
  run: () => Promise<unknown>
}

function createStatement(
  query: string,
  state: {
    createAttempts: string[]
    existingSlugs: Set<string>
  },
): MockStatement {
  return {
    query,
    bindings: [],
    bind(...values: unknown[]) {
      this.bindings = values
      return this
    },
    async first<T = Record<string, unknown>>() {
      if (query.includes('SELECT id FROM gates WHERE slug = ? LIMIT 1')) {
        const slug = String(this.bindings[0] ?? '')

        if (state.existingSlugs.has(slug)) {
          return { id: 'existing-gate' } as T
        }
      }

      return null
    },
    async all<T = Record<string, unknown>>() {
      return { results: [] as T[] }
    },
    async run() {
      if (query.includes('INSERT INTO create_attempts')) {
        // Mirrors the single conditional INSERT ... SELECT ... WHERE count < max.
        const fingerprintHash = String(this.bindings[1] ?? '')
        const max = Number(this.bindings[5])
        const current = state.createAttempts.filter((entry) => entry === fingerprintHash).length

        if (current >= max) {
          return { meta: { changes: 0 } }
        }

        state.createAttempts.push(fingerprintHash)

        return { meta: { changes: 1 } }
      }

      return {}
    },
  }
}

function createDatabase(existingSlugs: string[] = []) {
  const state = {
    createAttempts: [] as string[],
    existingSlugs: new Set(existingSlugs),
  }

  const db = {
    prepare: vi.fn((query: string) => createStatement(query, state)),
    batch: vi.fn(async (statements: unknown[]) => {
      for (const statement of statements as MockStatement[]) {
        if (statement.query.includes('INSERT INTO gates')) {
          state.existingSlugs.add(String(statement.bindings[1] ?? ''))
        }
      }

      return statements
    }),
  } as unknown as GateletDatabase

  return {
    db,
    state,
  }
}

function createRequest(body: Record<string, unknown>) {
  return new Request('https://gatelet.test/api/gates', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.10',
      'user-agent': 'vitest-create-client',
    },
    body: JSON.stringify(body),
  })
}

function createContext(
  db: GateletDatabase,
  request: Request,
  envOverrides: Record<string, string> = {},
) {
  return {
    env: {
      GATELET_DB: db,
      GATELET_CREATE_RATE_LIMIT_MAX: '2',
      GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES: '60',
      ...envOverrides,
    },
    request,
  }
}

describe('onRequestPost public gate creation rate limiting', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(gates.runCleanupIfDue).mockResolvedValue(false)
  })

  it('counts invalid create attempts toward the public create rate limit', async () => {
    const { db, state } = createDatabase()
    const firstResponse = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'x',
          mode: 'captcha',
          links: ['https://example.test/invalid'],
        }),
      ),
    )
    const secondResponse = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'x',
          mode: 'captcha',
          links: ['https://example.test/invalid'],
        }),
      ),
    )
    const limitedResponse = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'fresh-path',
          mode: 'captcha',
          links: ['https://example.test/success'],
        }),
      ),
    )

    expect(firstResponse.status).toBe(400)
    expect(secondResponse.status).toBe(400)
    expect(limitedResponse.status).toBe(429)
    expect(state.createAttempts).toHaveLength(2)
  })

  it('counts failed create attempts such as slug collisions toward the same limit', async () => {
    const { db, state } = createDatabase(['taken-path'])

    const failedResponse = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'taken-path',
          mode: 'captcha',
          links: ['https://example.test/collision'],
        }),
        {
          GATELET_CREATE_RATE_LIMIT_MAX: '1',
        },
      ),
    )
    const limitedResponse = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'open-path',
          mode: 'captcha',
          links: ['https://example.test/open'],
        }),
        {
          GATELET_CREATE_RATE_LIMIT_MAX: '1',
        },
      ),
    )

    expect(failedResponse.status).toBe(409)
    expect(limitedResponse.status).toBe(429)
    expect(state.createAttempts).toHaveLength(1)
  })

  it('rejects immediate redirect for public gate creation', async () => {
    const { db, state } = createDatabase()

    const response = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'inspect-first',
          mode: 'captcha',
          passAction: 'redirect',
          links: ['https://example.test/inspect-first'],
        }),
      ),
    )
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(403)
    expect(payload).toMatchObject({
      ok: false,
      error: 'redirect_admin_only',
      message: 'Immediate redirect is only available for admin-created gates.',
    })
    expect(state.createAttempts).toHaveLength(1)
  })

  it('rejects public create passwords shorter than eight characters', async () => {
    const { db, state } = createDatabase()

    const response = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'short-pass',
          mode: 'password',
          password: '1234567',
          links: ['https://example.test/short-pass'],
        }),
      ),
    )
    const payload = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(400)
    expect(payload).toMatchObject({
      ok: false,
      error: 'invalid_password',
      message: 'Password must be at least 8 characters.',
    })
    expect(state.createAttempts).toHaveLength(1)
  })

  it('frees an expired gate that still holds the requested slug before checking availability', async () => {
    const { db } = createDatabase()

    const response = await onRequestPost(
      createContext(
        db,
        createRequest({
          slug: 'reused-path',
          mode: 'captcha',
          links: ['https://example.test/reused'],
        }),
      ),
    )

    expect(response.status).toBe(201)

    const batches = vi.mocked(db.batch).mock.calls.map(
      ([statements]) => statements as unknown as MockStatement[],
    )

    expect(
      batches[0].some(
        (statement) =>
          statement.query.includes('DELETE FROM gates') &&
          statement.query.includes('expires_at <= CURRENT_TIMESTAMP') &&
          statement.bindings[0] === 'reused-path',
      ),
    ).toBe(true)
  })
})
