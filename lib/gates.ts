export type GateMode = 'captcha' | 'password' | 'captcha_password'
export type PassAction = 'reveal' | 'redirect'

type D1QueryResult<T> = {
  results: T[]
}

type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>>
  run(): Promise<D1RunResult>
}

type D1RunResult = {
  meta?: {
    changes?: number
  }
}

export type GateletDatabase = {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}

export type GateletEnv = {
  GATELET_ADMIN_API_KEY?: string
  GATELET_ADSENSE_CLIENT_ID?: string
  GATELET_ADSENSE_DENIED_PRIMARY_SLOT?: string
  GATELET_ADSENSE_DENIED_SECONDARY_SLOT?: string
  GATELET_DB?: GateletDatabase
  GATELET_CLEANUP_INTERVAL_MINUTES?: string
  GATELET_CREATE_RATE_LIMIT_MAX?: string
  GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX?: string
  GATELET_AVAILABILITY_RATE_LIMIT_MAX?: string
  GATELET_AVAILABILITY_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX?: string
  GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_LOOKUP_RATE_LIMIT_MAX?: string
  GATELET_LOOKUP_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_SUPPORT_CACHE_MINUTES?: string
  GATELET_SUPPORT_CHECKOUT_RATE_LIMIT_MAX?: string
  GATELET_SUPPORT_CHECKOUT_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_SUPPORT_CURRENCY?: string
  GATELET_SUPPORT_READ_RATE_LIMIT_MAX?: string
  GATELET_SUPPORT_READ_RATE_LIMIT_WINDOW_MINUTES?: string
  GATELET_SUPPORT_MONTHLY_COST_CENTS?: string
  STRIPE_PUBLISHABLE_KEY?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_SUPPORT_RECURRING_PRICE_ID?: string
  STRIPE_SUPPORT_MONTHLY_PRICE_ID?: string
  STRIPE_SUPPORT_ONE_TIME_PRICE_ID?: string
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
}

export type ApiErrorPayload = {
  ok: false
  error: string
  message: string
  redirectUrl?: string
}

type GateRow = {
  id: string
  slug: string
  mode: GateMode
  pass_action: PassAction
  password_hash: string | null
  status: 'active' | 'disabled'
  destination_count: number
  expires_at: string | null
}

type GateLinkRow = {
  destination_url: string
}

type GateUnlockChallengeRow = {
  id: string
  answer_hash: string
  fingerprint_hash: string | null
}

type CountRow = {
  total: number | string
}

type EventTypeRow = {
  event_type: EventType
}

type TurnstileVerifyResponse = {
  success?: boolean
  hostname?: string
  action?: string
}

type EventType = 'create' | 'pass' | 'fail' | 'reveal'

type RateLimitResult = {
  limited: boolean
  retryAfterSeconds: number
}

export type RequestRateLimitScope =
  | 'lookup'
  | 'availability'
  | 'support_read'
  | 'support_checkout'

type RateLimitSettings = {
  createMax: number
  createWindowMinutes: number
  failedUnlockMax: number
  failedUnlockWindowMinutes: number
  gateFailedUnlockMax: number
  gateFailedUnlockWindowMinutes: number
}

export type GateRecord = {
  id: string
  slug: string
  mode: GateMode
  passAction: PassAction
  passwordHash: string | null
  status: 'active' | 'disabled'
  linkCount: number
  expiresAt: string | null
}

export type GateUnlockChallenge = {
  id: string
  prompt: string
  options: string[]
}

const encoder = new TextEncoder()
const PASSWORD_ITERATIONS = 120000
const PASSWORD_KEY_LENGTH = 256
const PASSWORD_SALT_BYTES = 16
const DEFAULT_CREATE_RATE_LIMIT_MAX = 5
const DEFAULT_CREATE_RATE_LIMIT_WINDOW_MINUTES = 60
const DEFAULT_FAILED_UNLOCK_RATE_LIMIT_MAX = 8
const DEFAULT_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES = 15
const DEFAULT_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX = 100
const DEFAULT_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES = 60
const FAILURE_REDIRECT_CONSECUTIVE_THRESHOLD = 3
const GATE_UNLOCK_CHALLENGE_WINDOW_MINUTES = 10
const DEFAULT_CLEANUP_INTERVAL_MINUTES = 15
const CLEANUP_MARKER_KEY = 'last_cleanup'
const MIN_ATTEMPT_RETENTION_MINUTES = 24 * 60
const MAX_REQUEST_WINDOW_MINUTES = 24 * 60
const REQUEST_COUNTER_RETENTION_SECONDS = 2 * 24 * 60 * 60
const SUPPORT_CACHE_RETENTION_SECONDS = 7 * 24 * 60 * 60
const REQUEST_RATE_LIMITS: Record<
  RequestRateLimitScope,
  {
    maxKey: Exclude<keyof GateletEnv, 'GATELET_DB'>
    windowKey: Exclude<keyof GateletEnv, 'GATELET_DB'>
    defaultMax: number
    defaultWindowMinutes: number
  }
> = {
  lookup: {
    maxKey: 'GATELET_LOOKUP_RATE_LIMIT_MAX',
    windowKey: 'GATELET_LOOKUP_RATE_LIMIT_WINDOW_MINUTES',
    defaultMax: 300,
    defaultWindowMinutes: 1,
  },
  availability: {
    maxKey: 'GATELET_AVAILABILITY_RATE_LIMIT_MAX',
    windowKey: 'GATELET_AVAILABILITY_RATE_LIMIT_WINDOW_MINUTES',
    defaultMax: 60,
    defaultWindowMinutes: 1,
  },
  support_read: {
    maxKey: 'GATELET_SUPPORT_READ_RATE_LIMIT_MAX',
    windowKey: 'GATELET_SUPPORT_READ_RATE_LIMIT_WINDOW_MINUTES',
    defaultMax: 30,
    defaultWindowMinutes: 1,
  },
  support_checkout: {
    maxKey: 'GATELET_SUPPORT_CHECKOUT_RATE_LIMIT_MAX',
    windowKey: 'GATELET_SUPPORT_CHECKOUT_RATE_LIMIT_WINDOW_MINUTES',
    defaultMax: 10,
    defaultWindowMinutes: 15,
  },
}
const DEFAULT_RETENTION_DAYS = 30
const PERMANENT_RETENTION_VALUE = 'permanent'
const INACTIVE_GATE_CLEANUP_DAYS = 90
const MIN_RETENTION_DAYS = 1
const MAX_RETENTION_DAYS = 365

const GATE_UNLOCK_CHALLENGE_PROMPT = 'Are you an AI?'
const GATE_UNLOCK_CHALLENGE_OPTIONS = ['Yes', 'No'] as const
const GATE_UNLOCK_CHALLENGE_ANSWER = 'No'

export const MAX_LINKS = 5
export const MIN_PASSWORD_LENGTH = 8
export const MIN_SLUG_LENGTH = 3
export const MAX_SLUG_LENGTH = 64
export const RESERVED_SLUGS = new Set(['api', 'abuse', 'denied', 'privacy', 'support', 'terms'])

export function errorResponse(
  status: number,
  error: string,
  message: string,
  redirectUrl?: string,
) {
  const payload: ApiErrorPayload = {
    ok: false,
    error,
    message,
  }

  if (redirectUrl) {
    payload.redirectUrl = redirectUrl
  }

  return Response.json(
    payload,
    { status },
  )
}

export function rateLimitResponse(
  message: string,
  retryAfterSeconds: number,
  redirectUrl?: string,
) {
  const payload: ApiErrorPayload = {
    ok: false,
    error: 'rate_limited',
    message,
  }

  if (redirectUrl) {
    payload.redirectUrl = redirectUrl
  }

  return Response.json(payload, {
    status: 429,
    headers: {
      'Retry-After': String(Math.max(1, retryAfterSeconds)),
    },
  })
}

export function getFailureRedirectUrl(request: Request) {
  return new URL('/denied', request.url).toString()
}

export function isAdminApiRequestAuthorized(request: Request, env: GateletEnv) {
  const configuredKey = env.GATELET_ADMIN_API_KEY?.trim() ?? ''

  if (!configuredKey) {
    return false
  }

  const authorization = request.headers.get('authorization')?.trim() ?? ''
  const providedKey = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : (request.headers.get('x-gatelet-admin-key')?.trim() ?? '')

  return timingSafeStringEqual(providedKey, configuredKey)
}

/**
 * Compares in time that depends only on the secret's length, never on how many
 * leading characters match.
 */
function timingSafeStringEqual(provided: string, secret: string) {
  const providedBytes = encoder.encode(provided)
  const secretBytes = encoder.encode(secret)
  let difference = providedBytes.length ^ secretBytes.length

  for (let index = 0; index < secretBytes.length; index += 1) {
    difference |= (providedBytes[index] ?? 0) ^ secretBytes[index]
  }

  return difference === 0
}

export function normalizeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

export function parseGateMode(value: unknown): GateMode | null {
  if (value === 'captcha' || value === 'password' || value === 'captcha_password') {
    return value
  }

  return null
}

export function parsePassAction(value: unknown): PassAction | null {
  if (value === 'reveal' || value === 'redirect') {
    return value
  }

  return null
}

export function parseRetentionDays(value: unknown) {
  if (value === PERMANENT_RETENTION_VALUE) {
    return {
      ok: true as const,
      retentionDays: null,
    }
  }

  const rawValue = value === undefined ? DEFAULT_RETENTION_DAYS : value
  const retentionDays =
    typeof rawValue === 'string' && rawValue.trim()
      ? Number(rawValue)
      : typeof rawValue === 'number'
        ? rawValue
        : Number.NaN

  if (!Number.isInteger(retentionDays)) {
    return {
      ok: false as const,
      message: 'Retention must be a whole number of days.',
    }
  }

  if (retentionDays < MIN_RETENTION_DAYS || retentionDays > MAX_RETENTION_DAYS) {
    return {
      ok: false as const,
      message: `Retention must be between ${MIN_RETENTION_DAYS} and ${MAX_RETENTION_DAYS} days.`,
    }
  }

  return {
    ok: true as const,
    retentionDays,
  }
}

export function validateLinks(value: unknown) {
  if (!Array.isArray(value)) {
    return {
      ok: false as const,
      message: 'Links must be an array of URLs.',
    }
  }

  const links = value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)

  if (links.length === 0) {
    return {
      ok: false as const,
      message: 'At least one link is required.',
    }
  }

  if (links.length > MAX_LINKS) {
    return {
      ok: false as const,
      message: `No more than ${MAX_LINKS} links are allowed per gate.`,
    }
  }

  const invalid = links.find((entry) => !isHttpUrl(entry))

  if (invalid) {
    return {
      ok: false as const,
      message: 'Links must use http or https URLs.',
    }
  }

  return {
    ok: true as const,
    links,
  }
}

export function validateSlug(value: unknown) {
  if (typeof value !== 'string') {
    return {
      ok: false as const,
      message: 'Path is required.',
    }
  }

  const slug = normalizeSlug(value)

  if (slug.length < MIN_SLUG_LENGTH) {
    return {
      ok: false as const,
      message: `Path must be at least ${MIN_SLUG_LENGTH} characters.`,
    }
  }

  if (slug.length > MAX_SLUG_LENGTH) {
    return {
      ok: false as const,
      message: `Path must be ${MAX_SLUG_LENGTH} characters or fewer.`,
    }
  }

  if (RESERVED_SLUGS.has(slug)) {
    return {
      ok: false as const,
      message: 'That path is reserved.',
    }
  }

  return {
    ok: true as const,
    slug,
  }
}

export async function readJsonBody<T>(request: Request) {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES))
  const hash = await derivePasswordHash(password, salt, PASSWORD_ITERATIONS)

  return `pbkdf2_sha256$${PASSWORD_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(hash)}`
}

export async function verifyPassword(password: string, storedHash: string | null) {
  if (!storedHash) {
    return false
  }

  const [algorithm, iterationText, saltHex, hashHex] = storedHash.split('$')

  if (
    algorithm !== 'pbkdf2_sha256' ||
    !iterationText ||
    !saltHex ||
    !hashHex
  ) {
    return false
  }

  const iterations = Number(iterationText)

  if (!Number.isFinite(iterations) || iterations <= 0) {
    return false
  }

  const salt = hexToBytes(saltHex)
  const expectedHash = hexToBytes(hashHex)
  const actualHash = await derivePasswordHash(password, salt, iterations)

  return constantTimeEqual(expectedHash, actualHash)
}

export async function deleteExpiredGates(db: GateletDatabase, env: GateletEnv = {}) {
  const settings = getRateLimitSettings(env)
  const nowSeconds = Math.floor(Date.now() / 1000)
  const expiredOrInactiveGateIdsQuery =
    `SELECT id
     FROM gates
     WHERE is_admin_permanent = 0
       AND expires_at IS NOT NULL
       AND expires_at <= CURRENT_TIMESTAMP
      UNION
      SELECT id
      FROM gates
      WHERE is_admin_permanent = 0
        AND created_at <= datetime('now', '-${INACTIVE_GATE_CLEANUP_DAYS} days')
        AND NOT EXISTS (
          SELECT 1
          FROM access_events
          WHERE access_events.gate_id = gates.id
            AND access_events.created_at > datetime('now', '-${INACTIVE_GATE_CLEANUP_DAYS} days')
        )`

  await db.batch([
    db.prepare(
      `DELETE FROM gate_links
       WHERE gate_id IN (${expiredOrInactiveGateIdsQuery})`,
    ),
    db.prepare(
      `DELETE FROM access_events
       WHERE gate_id IN (${expiredOrInactiveGateIdsQuery})`,
    ),
    db.prepare(
      `DELETE FROM gates
       WHERE id IN (${expiredOrInactiveGateIdsQuery})`,
    ),
    db.prepare(
      `DELETE FROM gate_unlock_challenges
       WHERE expires_at <= CURRENT_TIMESTAMP`,
    ),
    db
      .prepare(
        `DELETE FROM create_attempts
         WHERE created_at < datetime('now', ?)`,
      )
      .bind(`-${Math.max(settings.createWindowMinutes, MIN_ATTEMPT_RETENTION_MINUTES)} minutes`),
    // Events older than the inactivity window can no longer keep a gate alive.
    db.prepare(
      `DELETE FROM access_events
       WHERE created_at < datetime('now', '-${INACTIVE_GATE_CLEANUP_DAYS} days')`,
    ),
    db
      .prepare(
        `DELETE FROM request_counters
         WHERE window_start < ?`,
      )
      .bind(nowSeconds - REQUEST_COUNTER_RETENTION_SECONDS),
    db
      .prepare(
        `DELETE FROM support_cache
         WHERE fetched_at < ?`,
      )
      .bind(nowSeconds - SUPPORT_CACHE_RETENTION_SECONDS),
  ])
}

/**
 * Pages Functions have no cron, so cleanup piggybacks on requests but runs at
 * most once per interval. A cheap read decides whether it is due; one atomic
 * upsert lets exactly one request claim the run.
 */
export async function runCleanupIfDue(db: GateletDatabase, env: GateletEnv) {
  try {
    const intervalSeconds =
      parseRateLimitInteger(
        env.GATELET_CLEANUP_INTERVAL_MINUTES,
        DEFAULT_CLEANUP_INTERVAL_MINUTES,
        1,
        MAX_REQUEST_WINDOW_MINUTES,
      ) * 60
    const nowSeconds = Math.floor(Date.now() / 1000)
    const marker = await db
      .prepare('SELECT value FROM maintenance_state WHERE key = ? LIMIT 1')
      .bind(CLEANUP_MARKER_KEY)
      .first<{ value: string }>()

    if (marker && nowSeconds - Number(marker.value) < intervalSeconds) {
      return false
    }

    const claimed = await db
      .prepare(
        `INSERT INTO maintenance_state (key, value)
         VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value
         WHERE CAST(maintenance_state.value AS INTEGER) <= ?
         RETURNING key`,
      )
      .bind(CLEANUP_MARKER_KEY, String(nowSeconds), nowSeconds - intervalSeconds)
      .first<{ key: string }>()

    if (!claimed) {
      return false
    }

    await deleteExpiredGates(db, env)

    return true
  } catch (error) {
    console.error('Gatelet cleanup failed', error)
    return false
  }
}

/**
 * Cleanup runs only periodically, so an expired gate can still hold its slug.
 * Free that one slug right before it is reused.
 */
export async function deleteExpiredGateBySlug(db: GateletDatabase, slug: string) {
  const expiredGateIdQuery =
    `SELECT id
     FROM gates
     WHERE slug = ?
       AND is_admin_permanent = 0
       AND expires_at IS NOT NULL
       AND expires_at <= CURRENT_TIMESTAMP`

  await db.batch([
    db.prepare(`DELETE FROM gate_links WHERE gate_id IN (${expiredGateIdQuery})`).bind(slug),
    db.prepare(`DELETE FROM access_events WHERE gate_id IN (${expiredGateIdQuery})`).bind(slug),
    db
      .prepare(`DELETE FROM gate_unlock_challenges WHERE gate_id IN (${expiredGateIdQuery})`)
      .bind(slug),
    db
      .prepare(
        `DELETE FROM gates
         WHERE slug = ?
           AND is_admin_permanent = 0
           AND expires_at IS NOT NULL
           AND expires_at <= CURRENT_TIMESTAMP`,
      )
      .bind(slug),
  ])
}

export async function findGateBySlug(db: GateletDatabase, slug: string) {
  const row = await db
    .prepare(
      `SELECT id, slug, mode, pass_action, password_hash, status, destination_count, expires_at
       FROM gates
       WHERE slug = ?
         AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
       LIMIT 1`,
    )
    .bind(slug)
    .first<GateRow>()

  if (!row) {
    return null
  }

  return {
    id: row.id,
    slug: row.slug,
    mode: row.mode,
    passAction: row.pass_action,
    passwordHash: row.password_hash,
    status: row.status,
    linkCount: row.destination_count,
    expiresAt: row.expires_at,
  } satisfies GateRecord
}

export async function getGateLinks(db: GateletDatabase, gateId: string) {
  const result = await db
    .prepare(
      `SELECT destination_url
       FROM gate_links
       WHERE gate_id = ?
       ORDER BY position ASC`,
    )
    .bind(gateId)
    .all<GateLinkRow>()

  return result.results.map((row) => row.destination_url)
}

export async function issueGateUnlockChallenge(
  db: GateletDatabase,
  gateId: string,
  request: Request,
): Promise<GateUnlockChallenge> {
  const fingerprintHash = await getRequestFingerprintHash(request)
  const challengeId = crypto.randomUUID()
  const answerHash = await digestHex(
    normalizeGateUnlockChallengeAnswer(GATE_UNLOCK_CHALLENGE_ANSWER),
  )
  const clearPreviousChallenge = fingerprintHash
    ? db
        .prepare(
          `DELETE FROM gate_unlock_challenges
           WHERE gate_id = ?
             AND fingerprint_hash = ?`,
        )
        .bind(gateId, fingerprintHash)
    : db
        .prepare(
          `DELETE FROM gate_unlock_challenges
           WHERE gate_id = ?
             AND fingerprint_hash IS NULL`,
        )
        .bind(gateId)

  await db.batch([
    clearPreviousChallenge,
    db
      .prepare(
        `INSERT INTO gate_unlock_challenges (
           id,
           gate_id,
           fingerprint_hash,
           answer_hash,
           expires_at
         )
         VALUES (?, ?, ?, ?, datetime('now', ?))`,
      )
      .bind(
        challengeId,
        gateId,
        fingerprintHash,
        answerHash,
        `+${GATE_UNLOCK_CHALLENGE_WINDOW_MINUTES} minutes`,
      ),
  ])

  return {
    id: challengeId,
    prompt: GATE_UNLOCK_CHALLENGE_PROMPT,
    options: shuffleGateUnlockChallengeOptions(GATE_UNLOCK_CHALLENGE_OPTIONS),
  }
}

export async function verifyGateUnlockChallenge(
  db: GateletDatabase,
  gateId: string,
  challengeId: string,
  challengeAnswer: string,
  request: Request,
) {
  const row = await db
    .prepare(
      `SELECT id, answer_hash, fingerprint_hash
       FROM gate_unlock_challenges
       WHERE id = ?
         AND gate_id = ?
         AND expires_at > CURRENT_TIMESTAMP
       LIMIT 1`,
    )
    .bind(challengeId, gateId)
    .first<GateUnlockChallengeRow>()

  if (!row) {
    return false
  }

  const fingerprintHash = await getRequestFingerprintHash(request)

  if ((row.fingerprint_hash ?? null) !== (fingerprintHash ?? null)) {
    return false
  }

  const answerHash = await digestHex(
    normalizeGateUnlockChallengeAnswer(challengeAnswer),
  )

  await db
    .prepare(
      `DELETE FROM gate_unlock_challenges
       WHERE id = ?`,
    )
    .bind(row.id)
    .run()

  return constantTimeEqual(hexToBytes(row.answer_hash), hexToBytes(answerHash))
}

export async function logAccessEvent(
  db: GateletDatabase,
  gateId: string,
  eventType: EventType,
  request: Request,
) {
  const userAgent = request.headers.get('user-agent')
  const ipHash = await getRequestFingerprintHash(request)

  await db
    .prepare(
      `INSERT INTO access_events (id, gate_id, event_type, ip_hash, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), gateId, eventType, ipHash, userAgent)
    .run()
}

const TURNSTILE_DUMMY_SECRET_PATTERN = /^[123]x0+AA$/

/**
 * Verifies a Turnstile token with Cloudflare and checks that it was issued for
 * this site (hostname) and, when given, for the expected widget action.
 * Cloudflare's documented dummy test secrets always answer with
 * "example.com", so the hostname check is skipped for those local-dev keys.
 */
export async function verifyTurnstile(
  secret: string,
  token: string,
  request: Request,
  expectedAction?: string,
) {
  const ip = request.headers.get('cf-connecting-ip')
  const payload = new FormData()
  payload.append('secret', secret)
  payload.append('response', token)

  if (ip) {
    payload.append('remoteip', ip)
  }

  const response = await fetch(
    'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    {
      method: 'POST',
      body: payload,
    },
  )

  if (!response.ok) {
    return false
  }

  const result = (await response.json()) as TurnstileVerifyResponse

  if (result.success !== true) {
    return false
  }

  if (TURNSTILE_DUMMY_SECRET_PATTERN.test(secret)) {
    return true
  }

  const expectedHostname = new URL(request.url).hostname.toLowerCase()

  if (result.hostname?.toLowerCase() !== expectedHostname) {
    return false
  }

  return !expectedAction || result.action === expectedAction
}

/**
 * Counts this create attempt and enforces the per-client limit in one SQL
 * statement: the row is inserted only while the client is under the limit, so
 * concurrent requests cannot all slip past a separate check.
 */
export async function reserveCreateAttempt(
  db: GateletDatabase,
  request: Request,
  env: GateletEnv,
): Promise<RateLimitResult> {
  const settings = getRateLimitSettings(env)
  const retryAfterSeconds = settings.createWindowMinutes * 60

  if (settings.createMax === 0) {
    return { limited: false, retryAfterSeconds }
  }

  const fingerprintHash = await getRequestFingerprintHash(request)

  if (!fingerprintHash) {
    return { limited: false, retryAfterSeconds }
  }

  const result = await db
    .prepare(
      `INSERT INTO create_attempts (id, fingerprint_hash, user_agent)
       SELECT ?, ?, ?
       WHERE (
         SELECT COUNT(*)
         FROM create_attempts
         WHERE fingerprint_hash = ?
           AND datetime(created_at) >= datetime('now', ?)
       ) < ?`,
    )
    .bind(
      crypto.randomUUID(),
      fingerprintHash,
      request.headers.get('user-agent'),
      fingerprintHash,
      `-${settings.createWindowMinutes} minutes`,
      settings.createMax,
    )
    .run()

  return {
    limited: result.meta?.changes === 0,
    retryAfterSeconds,
  }
}

export async function checkFailedUnlockRateLimit(
  db: GateletDatabase,
  gateId: string,
  request: Request,
  env: GateletEnv,
): Promise<RateLimitResult> {
  const settings = getRateLimitSettings(env)

  if (settings.failedUnlockMax === 0) {
    return {
      limited: false,
      retryAfterSeconds: settings.failedUnlockWindowMinutes * 60,
    }
  }

  const fingerprintHash = await getRequestFingerprintHash(request)

  if (!fingerprintHash) {
    return {
      limited: false,
      retryAfterSeconds: settings.failedUnlockWindowMinutes * 60,
    }
  }

  const count = await countRecentEventsByFingerprint(
    db,
    'fail',
    fingerprintHash,
    settings.failedUnlockWindowMinutes,
    gateId,
  )

  return {
    limited: count >= settings.failedUnlockMax,
    retryAfterSeconds: settings.failedUnlockWindowMinutes * 60,
  }
}

/**
 * Fixed-window counter per client (IPv6 grouped by /64) and scope, for
 * endpoints that have no failure signal of their own. A client that is already
 * over the limit is refused from a read alone, so a flood costs reads, not one
 * D1 write per request. Otherwise one atomic upsert counts the request and
 * reads the total. If the counter table is unavailable the request is allowed:
 * availability beats a hard dependency for a friction product.
 */
export async function checkRequestRateLimit(
  db: GateletDatabase,
  request: Request,
  env: GateletEnv,
  scope: RequestRateLimitScope,
): Promise<RateLimitResult> {
  const definition = REQUEST_RATE_LIMITS[scope]
  const max = parseRateLimitInteger(env[definition.maxKey], definition.defaultMax, 0)
  const windowMinutes = parseRateLimitInteger(
    env[definition.windowKey],
    definition.defaultWindowMinutes,
    1,
    MAX_REQUEST_WINDOW_MINUTES,
  )
  const windowSeconds = windowMinutes * 60

  if (max === 0) {
    return { limited: false, retryAfterSeconds: windowSeconds }
  }

  try {
    const fingerprintHash = await getRequestFingerprintHash(request)

    if (!fingerprintHash) {
      return { limited: false, retryAfterSeconds: windowSeconds }
    }

    const window = getCounterWindow(windowSeconds)
    const scopeKey = `${scope}:${fingerprintHash}`
    const current = await readCounter(db, scopeKey, window.start)

    if (current >= max) {
      return { limited: true, retryAfterSeconds: window.retryAfterSeconds }
    }

    const hits = await incrementCounter(db, scopeKey, window.start)

    return {
      limited: hits > max,
      retryAfterSeconds: window.retryAfterSeconds,
    }
  } catch (error) {
    console.error('Gatelet request rate limit unavailable', error)

    return { limited: false, retryAfterSeconds: windowSeconds }
  }
}

function getCounterWindow(windowSeconds: number) {
  const nowSeconds = Math.floor(Date.now() / 1000)
  const start = nowSeconds - (nowSeconds % windowSeconds)

  return {
    start,
    retryAfterSeconds: Math.max(1, start + windowSeconds - nowSeconds),
  }
}

async function readCounter(db: GateletDatabase, scopeKey: string, windowStart: number) {
  const row = await db
    .prepare(
      `SELECT hits
       FROM request_counters
       WHERE scope_key = ?
         AND window_start = ?`,
    )
    .bind(scopeKey, windowStart)
    .first<{ hits: number | string }>()

  return Number(row?.hits ?? 0)
}

async function incrementCounter(db: GateletDatabase, scopeKey: string, windowStart: number) {
  const row = await db
    .prepare(
      `INSERT INTO request_counters (scope_key, window_start, hits)
       VALUES (?, ?, 1)
       ON CONFLICT(scope_key, window_start) DO UPDATE SET hits = hits + 1
       RETURNING hits`,
    )
    .bind(scopeKey, windowStart)
    .first<{ hits: number | string }>()

  return Number(row?.hits ?? 0)
}

function getGatePasswordFailureKey(gateId: string) {
  return `gate_pw_fail:${gateId}`
}

/**
 * Counts one wrong-password guess against a gate. Only real guesses count:
 * self-reported AI answers and bad CAPTCHA tokens cost the attacker nothing,
 * so letting them feed the lockout would let one client lock any gate.
 */
export async function recordGatePasswordFailure(
  db: GateletDatabase,
  gateId: string,
  env: GateletEnv,
) {
  const settings = getRateLimitSettings(env)

  if (settings.gateFailedUnlockMax === 0) {
    return
  }

  try {
    const window = getCounterWindow(settings.gateFailedUnlockWindowMinutes * 60)

    await incrementCounter(db, getGatePasswordFailureKey(gateId), window.start)
  } catch (error) {
    console.error('Gatelet gate failure counter unavailable', error)
  }
}

/**
 * Caps wrong-password guesses for one gate across every client. Per-client
 * limits do not stop an attacker who rotates addresses, so once a gate has seen
 * GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX wrong passwords in the current
 * window it refuses unlock attempts until the next window starts.
 */
export async function checkGateFailureLockout(
  db: GateletDatabase,
  gateId: string,
  env: GateletEnv,
): Promise<RateLimitResult> {
  const settings = getRateLimitSettings(env)
  const window = getCounterWindow(settings.gateFailedUnlockWindowMinutes * 60)

  if (settings.gateFailedUnlockMax === 0) {
    return { limited: false, retryAfterSeconds: window.retryAfterSeconds }
  }

  try {
    const failures = await readCounter(db, getGatePasswordFailureKey(gateId), window.start)

    return {
      limited: failures >= settings.gateFailedUnlockMax,
      retryAfterSeconds: window.retryAfterSeconds,
    }
  } catch (error) {
    console.error('Gatelet gate failure lockout unavailable', error)

    return { limited: false, retryAfterSeconds: window.retryAfterSeconds }
  }
}

export async function shouldRedirectAfterFailedVerification(
  db: GateletDatabase,
  gateId: string,
  request: Request,
) {
  const fingerprintHash = await getRequestFingerprintHash(request)

  if (!fingerprintHash) {
    return false
  }

  const result = await db
    .prepare(
      `SELECT event_type
       FROM access_events
       WHERE gate_id = ?
         AND ip_hash = ?
         AND event_type IN ('fail', 'pass', 'reveal')
       ORDER BY datetime(created_at) DESC, rowid DESC
       LIMIT ?`,
    )
    .bind(gateId, fingerprintHash, FAILURE_REDIRECT_CONSECUTIVE_THRESHOLD)
    .all<EventTypeRow>()

  if (result.results.length < FAILURE_REDIRECT_CONSECUTIVE_THRESHOLD) {
    return false
  }

  return result.results.every((row) => row.event_type === 'fail')
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  iterations: number,
) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    PASSWORD_KEY_LENGTH,
  )

  return new Uint8Array(bits)
}

async function digestHex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return bytesToHex(new Uint8Array(digest))
}

function shuffleGateUnlockChallengeOptions(options: readonly string[]) {
  const shuffled = [...options]

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomIndex(index + 1)
    const nextValue = shuffled[index]

    shuffled[index] = shuffled[swapIndex]
    shuffled[swapIndex] = nextValue
  }

  return shuffled
}

function normalizeGateUnlockChallengeAnswer(value: string) {
  return value.trim().toLowerCase()
}

function randomIndex(maxExclusive: number) {
  if (maxExclusive <= 1) {
    return 0
  }

  const randomValue = new Uint32Array(1)
  crypto.getRandomValues(randomValue)

  return randomValue[0] % maxExclusive
}

/**
 * Collapses an address to the unit rate limits should count. IPv4 stays as is.
 * IPv6 clients usually control a whole /64, so every address inside it maps to
 * the same value; otherwise rotating addresses would reset every limit.
 */
export function normalizeClientIp(rawIp: string) {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]

  if (!ip.includes(':')) {
    return ip
  }

  const groups = expandIpv6(ip)

  if (!groups) {
    return ip
  }

  const isIpv4Mapped =
    groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff

  if (isIpv4Mapped) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.')
  }

  return `v6/64:${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}`
}

function expandIpv6(value: string) {
  let text = value
  const ipv4Tail = text.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)

  if (ipv4Tail) {
    const octets = ipv4Tail.slice(1).map(Number)

    if (octets.some((octet) => octet > 255)) {
      return null
    }

    const high = ((octets[0] << 8) | octets[1]).toString(16)
    const low = ((octets[2] << 8) | octets[3]).toString(16)
    text = `${text.slice(0, text.length - ipv4Tail[0].length)}${high}:${low}`
  }

  const halves = text.split('::')

  if (halves.length > 2) {
    return null
  }

  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length

  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null
  }

  const parts = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]

  if (parts.length !== 8 || !parts.every((part) => /^[0-9a-f]{1,4}$/.test(part))) {
    return null
  }

  return parts.map((part) => Number.parseInt(part, 16))
}

async function getRequestFingerprintHash(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for')
  const forwardedIp = forwardedFor?.split(',')[0]?.trim() ?? ''
  const ip =
    request.headers.get('cf-connecting-ip')?.trim() ||
    forwardedIp ||
    request.headers.get('x-real-ip')?.trim() ||
    ''

  if (ip) {
    return digestHex(`ip:${normalizeClientIp(ip)}`)
  }

  const userAgent = request.headers.get('user-agent')?.trim() ?? ''
  const acceptLanguage = request.headers.get('accept-language')?.trim() ?? ''

  if (!userAgent) {
    return null
  }

  return digestHex(`ua:${userAgent}|lang:${acceptLanguage}`)
}

function getRateLimitSettings(env: GateletEnv): RateLimitSettings {
  return {
    createMax: parseRateLimitInteger(
      env.GATELET_CREATE_RATE_LIMIT_MAX,
      DEFAULT_CREATE_RATE_LIMIT_MAX,
      0,
    ),
    createWindowMinutes: parseRateLimitInteger(
      env.GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES,
      DEFAULT_CREATE_RATE_LIMIT_WINDOW_MINUTES,
      1,
    ),
    failedUnlockMax: parseRateLimitInteger(
      env.GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX,
      DEFAULT_FAILED_UNLOCK_RATE_LIMIT_MAX,
      0,
    ),
    failedUnlockWindowMinutes: parseRateLimitInteger(
      env.GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES,
      DEFAULT_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES,
      1,
    ),
    gateFailedUnlockMax: parseRateLimitInteger(
      env.GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX,
      DEFAULT_GATE_FAILED_UNLOCK_RATE_LIMIT_MAX,
      0,
    ),
    gateFailedUnlockWindowMinutes: parseRateLimitInteger(
      env.GATELET_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES,
      DEFAULT_GATE_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES,
      1,
      MAX_REQUEST_WINDOW_MINUTES,
    ),
  }
}

function parseRateLimitInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
) {
  if (!value) {
    return fallback
  }

  const parsed = Number(value.trim())

  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    return fallback
  }

  return parsed
}

async function countRecentEventsByFingerprint(
  db: GateletDatabase,
  eventType: EventType,
  fingerprintHash: string,
  windowMinutes: number,
  gateId?: string,
) {
  const query = gateId
    ? `SELECT COUNT(*) AS total
       FROM access_events
       WHERE event_type = ?
         AND ip_hash = ?
         AND gate_id = ?
         AND datetime(created_at) >= datetime('now', ?)`
    : `SELECT COUNT(*) AS total
       FROM access_events
       WHERE event_type = ?
         AND ip_hash = ?
         AND datetime(created_at) >= datetime('now', ?)`

  const bindings = gateId
    ? [eventType, fingerprintHash, gateId, `-${windowMinutes} minutes`]
    : [eventType, fingerprintHash, `-${windowMinutes} minutes`]

  const row = await db
    .prepare(query)
    .bind(...bindings)
    .first<CountRow>()

  return Number(row?.total ?? 0)
}

function bytesToHex(value: Uint8Array) {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(value: string) {
  const output = new Uint8Array(value.length / 2)

  for (let index = 0; index < output.length; index += 1) {
    output[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }

  return output
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) {
    return false
  }

  let difference = 0

  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index]
  }

  return difference === 0
}