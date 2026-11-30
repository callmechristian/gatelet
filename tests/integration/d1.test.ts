import { readdirSync, readFileSync } from 'node:fs'

import { Miniflare } from 'miniflare'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { onRequestPost as unlock } from '../../functions/api/gates/[slug]/unlock'
import { onRequestGet as supportGet } from '../../functions/api/support'
import {
  checkGateFailureLockout,
  checkRequestRateLimit,
  deleteExpiredGateBySlug,
  hashPassword,
  reserveCreateAttempt,
  runCleanupIfDue,
  type GateletDatabase,
  type GateletEnv,
} from '../../lib/gates'

// These tests run the real SQL of the abuse-hardening code against a real
// SQLite (Miniflare's D1) with migrations 0001-0007 applied.

const migrationsDirectory = new URL('../../migrations/', import.meta.url)

let miniflare: Miniflare
let d1: Awaited<ReturnType<Miniflare['getD1Database']>>
let db: GateletDatabase

function splitStatements(sql: string) {
  return sql
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean)
}

async function applyMigrations() {
  for (const file of readdirSync(migrationsDirectory).sort()) {
    const sql = readFileSync(new URL(file, migrationsDirectory), 'utf8')

    for (const statement of splitStatements(sql)) {
      await d1.prepare(statement).run()
    }
  }
}

async function resetData() {
  for (const table of [
    'gate_unlock_challenges',
    'access_events',
    'gate_links',
    'gates',
    'create_attempts',
    'request_counters',
    'maintenance_state',
    'support_cache',
  ]) {
    await d1.prepare(`DELETE FROM ${table}`).run()
  }
}

async function scalar(query: string, ...bindings: unknown[]) {
  const row = await d1.prepare(query).bind(...bindings).first<{ n: number }>()

  return Number(row?.n ?? 0)
}

function request(ip: string, init: RequestInit = {}) {
  return new Request('https://gatelet.test/api/x', {
    ...init,
    headers: { 'cf-connecting-ip': ip, ...((init.headers as Record<string, string>) ?? {}) },
  })
}

beforeAll(async () => {
  miniflare = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: ['DB'],
  })
  d1 = await miniflare.getD1Database('DB')
  db = d1 as unknown as GateletDatabase
  await applyMigrations()
}, 60_000)

afterAll(async () => {
  await miniflare?.dispose()
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  await resetData()
})

describe('migrations', () => {
  it('apply cleanly and migration 0007 can be re-run', async () => {
    const sql = readFileSync(new URL('0007_add_abuse_hardening.sql', migrationsDirectory), 'utf8')

    for (const statement of splitStatements(sql)) {
      await d1.prepare(statement).run()
    }

    expect(
      await scalar(
        `SELECT COUNT(*) AS n FROM sqlite_master
         WHERE name IN ('request_counters', 'maintenance_state', 'support_cache',
                        'idx_gates_created_at', 'idx_request_counters_window_start',
                        'idx_access_events_gate_type_created_at')`,
      ),
    ).toBe(6)
  })
})

describe('runCleanupIfDue', () => {
  it('claims the run once, deletes expired gates and prunes old rows', async () => {
    await d1
      .prepare(
        `INSERT INTO gates (id, slug, mode, expires_at)
         VALUES ('expired', 'old-gate', 'captcha', datetime('now', '-1 day')),
                ('alive', 'live-gate', 'captcha', datetime('now', '+1 day'))`,
      )
      .run()
    await d1
      .prepare(
        `INSERT INTO gate_links (id, gate_id, position, destination_url)
         VALUES ('l1', 'expired', 0, 'https://example.test/a')`,
      )
      .run()
    await d1
      .prepare(
        `INSERT INTO access_events (id, gate_id, event_type, created_at)
         VALUES ('e-old', 'alive', 'fail', datetime('now', '-120 days')),
                ('e-new', 'alive', 'fail', datetime('now'))`,
      )
      .run()
    await d1
      .prepare(
        `INSERT INTO create_attempts (id, fingerprint_hash, created_at)
         VALUES ('a-old', 'fp', datetime('now', '-3 days')), ('a-new', 'fp', datetime('now'))`,
      )
      .run()
    await d1
      .prepare(`INSERT INTO request_counters (scope_key, window_start, hits) VALUES ('k', 5, 1)`)
      .run()

    await expect(runCleanupIfDue(db, {})).resolves.toBe(true)
    await expect(runCleanupIfDue(db, {})).resolves.toBe(false)

    expect(await scalar(`SELECT COUNT(*) AS n FROM gates WHERE id = 'expired'`)).toBe(0)
    expect(await scalar(`SELECT COUNT(*) AS n FROM gates WHERE id = 'alive'`)).toBe(1)
    expect(await scalar(`SELECT COUNT(*) AS n FROM gate_links`)).toBe(0)
    expect(await scalar(`SELECT COUNT(*) AS n FROM access_events WHERE id = 'e-old'`)).toBe(0)
    expect(await scalar(`SELECT COUNT(*) AS n FROM access_events WHERE id = 'e-new'`)).toBe(1)
    expect(await scalar(`SELECT COUNT(*) AS n FROM create_attempts`)).toBe(1)
    expect(await scalar(`SELECT COUNT(*) AS n FROM request_counters`)).toBe(0)
  })

  it('frees only the expired gate that owns a slug', async () => {
    await d1
      .prepare(
        `INSERT INTO gates (id, slug, mode, expires_at, is_admin_permanent)
         VALUES ('expired', 'reuse-me', 'captcha', datetime('now', '-1 day'), 0),
                ('permanent', 'keep-me', 'captcha', datetime('now', '-1 day'), 1)`,
      )
      .run()

    await deleteExpiredGateBySlug(db, 'reuse-me')
    await deleteExpiredGateBySlug(db, 'keep-me')

    expect(await scalar(`SELECT COUNT(*) AS n FROM gates WHERE slug = 'reuse-me'`)).toBe(0)
    expect(await scalar(`SELECT COUNT(*) AS n FROM gates WHERE slug = 'keep-me'`)).toBe(1)
  })
})

describe('request counters and create attempts', () => {
  it('limits a client after the maximum and stops writing once it is over', async () => {
    const env: GateletEnv = { GATELET_LOOKUP_RATE_LIMIT_MAX: '2' }
    const results = []

    for (let index = 0; index < 6; index += 1) {
      results.push(await checkRequestRateLimit(db, request('203.0.113.7'), env, 'lookup'))
    }

    expect(results.map((result) => result.limited)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
    ])
    // Only the two allowed requests wrote; the other four were refused from a read.
    expect(await scalar(`SELECT SUM(hits) AS n FROM request_counters`)).toBe(2)
    // Another client in the same IPv6 /64 shares one counter, a different one does not.
    expect(
      (await checkRequestRateLimit(db, request('2001:db8:1:2::1'), env, 'lookup')).limited,
    ).toBe(false)
    expect(
      (await checkRequestRateLimit(db, request('203.0.113.8'), env, 'lookup')).limited,
    ).toBe(false)
  })

  it('reserveCreateAttempt admits exactly the maximum, even under concurrency', async () => {
    const env: GateletEnv = { GATELET_CREATE_RATE_LIMIT_MAX: '3' }
    const results = await Promise.all(
      Array.from({ length: 10 }, () => reserveCreateAttempt(db, request('203.0.113.9'), env)),
    )

    expect(results.filter((result) => !result.limited)).toHaveLength(3)
    expect(await scalar(`SELECT COUNT(*) AS n FROM create_attempts`)).toBe(3)
  })
})

describe('gate lockout through the real unlock handler', () => {
  const env = {
    GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX: '3',
    GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES: '60',
  }

  async function seedPasswordGate() {
    const passwordHash = await hashPassword('correct-password')

    await d1
      .prepare(
        `INSERT INTO gates (id, slug, mode, password_hash, destination_count)
         VALUES ('gate-1', 'locked-gate', 'password', ?, 1)`,
      )
      .bind(passwordHash)
      .run()
  }

  function attempt(ip: string, body: Record<string, unknown>) {
    return unlock({
      env: { ...env, GATELET_DB: db },
      params: { slug: 'locked-gate' },
      request: request(ip, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
  }

  it('is not tripped by self-reported AI answers from many clients', async () => {
    await seedPasswordGate()

    for (let index = 0; index < 12; index += 1) {
      const response = await attempt(`203.0.113.${index + 10}`, {
        challengeId: 'x',
        challengeAnswer: 'Yes',
      })

      expect(response.status).toBe(401)
    }

    expect(await scalar(`SELECT COUNT(*) AS n FROM access_events WHERE event_type = 'fail'`)).toBe(
      12,
    )
    expect((await checkGateFailureLockout(db, 'gate-1', env)).limited).toBe(false)

    const response = await attempt('203.0.113.99', { password: 'wrong-password' })
    expect(response.status).toBe(401)
  })

  it('locks the gate for everyone once wrong passwords reach the cap', async () => {
    await seedPasswordGate()

    for (let index = 0; index < 3; index += 1) {
      const response = await attempt(`198.51.100.${index + 10}`, { password: 'wrong-password' })
      const payload = (await response.json()) as { error: string }

      expect(response.status).toBe(401)
      expect(payload.error).toBe('invalid_password')
    }

    const locked = await attempt('198.51.100.99', { password: 'correct-password' })
    const payload = (await locked.json()) as { error: string }

    expect(locked.status).toBe(429)
    expect(payload.error).toBe('rate_limited')
    expect(Number(locked.headers.get('Retry-After'))).toBeGreaterThan(0)
  })
})

describe('support cache', () => {
  it('lists Stripe once for repeat visitors using the real cache SQL', async () => {
    const stripeCalls = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)

      if (url.includes('/v1/checkout/sessions?')) {
        return Response.json({
          data: [
            {
              id: 'cs_1',
              payment_status: 'paid',
              amount_total: 2500,
              currency: 'eur',
              metadata: { source: 'gatelet_support', support_mode: 'one_time' },
            },
          ],
          has_more: false,
        })
      }

      return Response.json({ data: [], has_more: false })
    })

    vi.stubGlobal('fetch', stripeCalls)

    const env: GateletEnv = {
      GATELET_DB: db,
      GATELET_SUPPORT_CURRENCY: 'eur',
      GATELET_SUPPORT_MONTHLY_COST_CENTS: '1000',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_support',
      STRIPE_SECRET_KEY: 'sk_test_support',
      STRIPE_SUPPORT_ONE_TIME_PRICE_ID: 'price_one_time',
    }
    const bodies = []

    for (let index = 0; index < 4; index += 1) {
      const response = await supportGet({ env, request: request(`203.0.113.${index + 1}`) })

      bodies.push((await response.json()) as { support: { coverage: { oneTimeCents: number } } })
    }

    expect(bodies.map((body) => body.support.coverage.oneTimeCents)).toEqual([
      2500, 2500, 2500, 2500,
    ])
    expect(stripeCalls).toHaveBeenCalledTimes(1)
    expect(await scalar(`SELECT COUNT(*) AS n FROM support_cache WHERE payload != ''`)).toBe(1)
  })
})
