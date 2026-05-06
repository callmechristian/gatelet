export type GateMode = 'captcha' | 'password' | 'captcha_password'

type D1QueryResult<T> = {
  results: T[]
}

type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>>
  run(): Promise<unknown>
}

export type GateletDatabase = {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}

export type GateletEnv = {
  GATELET_DB?: GateletDatabase
  FAILURE_REDIRECT_URL?: string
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
  password_hash: string | null
  status: 'active' | 'disabled'
  destination_count: number
}

type GateLinkRow = {
  destination_url: string
}

type TurnstileVerifyResponse = {
  success?: boolean
}

type EventType = 'create' | 'pass' | 'fail' | 'reveal'

export type GateRecord = {
  id: string
  slug: string
  mode: GateMode
  passwordHash: string | null
  status: 'active' | 'disabled'
  linkCount: number
}

const encoder = new TextEncoder()
const PASSWORD_ITERATIONS = 120000
const PASSWORD_KEY_LENGTH = 256
const PASSWORD_SALT_BYTES = 16

export const MAX_LINKS = 5
export const MIN_PASSWORD_LENGTH = 4
export const MIN_SLUG_LENGTH = 3
export const MAX_SLUG_LENGTH = 64
export const RESERVED_SLUGS = new Set(['api', 'denied'])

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

export function getFailureRedirectUrl(request: Request, env: GateletEnv) {
  const configuredUrl = env.FAILURE_REDIRECT_URL?.trim()

  if (configuredUrl) {
    try {
      return new URL(configuredUrl, request.url).toString()
    } catch {
      // Fall back to the built-in page when the configured value is invalid.
    }
  }

  return new URL('/denied', request.url).toString()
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

export async function findGateBySlug(db: GateletDatabase, slug: string) {
  const row = await db
    .prepare(
      `SELECT id, slug, mode, password_hash, status, destination_count
       FROM gates
       WHERE slug = ?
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
    passwordHash: row.password_hash,
    status: row.status,
    linkCount: row.destination_count,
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

export async function logAccessEvent(
  db: GateletDatabase,
  gateId: string,
  eventType: EventType,
  request: Request,
) {
  const userAgent = request.headers.get('user-agent')
  const ip = request.headers.get('cf-connecting-ip')
  const ipHash = ip ? await digestHex(ip) : null

  await db
    .prepare(
      `INSERT INTO access_events (id, gate_id, event_type, ip_hash, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), gateId, eventType, ipHash, userAgent)
    .run()
}

export async function verifyTurnstile(
  secret: string,
  token: string,
  request: Request,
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
  return result.success === true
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