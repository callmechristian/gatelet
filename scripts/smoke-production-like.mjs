import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const LOCAL_DEV_VARS_PATH = new URL('../.dev.vars', import.meta.url)

function readLocalDevVars() {
  if (!existsSync(LOCAL_DEV_VARS_PATH)) {
    return {}
  }

  const content = readFileSync(LOCAL_DEV_VARS_PATH, 'utf8')
  const values = {}

  for (const rawLine of content.split(/\r?\n/g)) {
    const line = rawLine.trim()

    if (!line || line.startsWith('#')) {
      continue
    }

    const separatorIndex = line.indexOf('=')

    if (separatorIndex <= 0) {
      continue
    }

    const key = line.slice(0, separatorIndex).trim()
    const value = line.slice(separatorIndex + 1).trim()

    if (!key) {
      continue
    }

    values[key] = value.replace(/^("|')(.*)\1$/u, '$2')
  }

  return values
}

const configEnv = {
  ...readLocalDevVars(),
  ...process.env,
}

const DEFAULT_BASE_URL = process.env.GATELET_SMOKE_BASE_URL?.trim() || 'http://127.0.0.1:8788'
const DEFAULT_CREATE_CAPTCHA_TOKEN =
  process.env.GATELET_SMOKE_CREATE_CAPTCHA_TOKEN?.trim() || 'XXXX.DUMMY.TOKEN.XXXX'
const REQUEST_TIMEOUT_MS = 15000
const SMOKE_USER_AGENT_PREFIX = 'gatelet-smoke-runner/'

function printUsage() {
  console.log(`Gatelet production-like smoke runner

Usage:
  node scripts/smoke-production-like.mjs [options]

Options:
  --base-url <url>                         Base URL for the Gatelet app.
                                          Default: ${DEFAULT_BASE_URL}
  --create-captcha-token <token>          Turnstile token to use when create-page CAPTCHA is enabled.
  --help                                   Show this help message.

Environment variables:
  GATELET_SMOKE_BASE_URL
  GATELET_SMOKE_CREATE_CAPTCHA_TOKEN
  GATELET_ADMIN_API_KEY                    Optional; required only for admin-only redirect smoke coverage.
`)
}

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    createCaptchaToken: DEFAULT_CREATE_CAPTCHA_TOKEN,
  }
  const positionals = []

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]

    if (argument === '--help' || argument === '-h') {
      options.help = true
      continue
    }

    if (argument === '--base-url') {
      options.baseUrl = argv[index + 1]?.trim() || ''
      index += 1
      continue
    }

    if (argument === '--create-captcha-token') {
      options.createCaptchaToken = argv[index + 1]?.trim() || ''
      index += 1
      continue
    }

    if (!argument.startsWith('-')) {
      positionals.push(argument)
      continue
    }

    throw new Error(`Unknown argument: ${argument}`)
  }

  if (positionals.length > 1) {
    throw new Error(`Unknown argument: ${positionals[1]}`)
  }

  if (positionals[0]) {
    options.baseUrl = positionals[0]
  }

  return options
}

function createRunId() {
  return `${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`
}

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function normalizeBaseUrl(value) {
  ensure(value, 'Base URL required. Pass --base-url or set GATELET_SMOKE_BASE_URL.')

  const url = new URL(value)
  url.pathname = url.pathname.replace(/\/+$/g, '')
  url.search = ''
  url.hash = ''

  return url.toString().replace(/\/+$/g, '')
}

function joinUrl(baseUrl, path) {
  return new URL(path, `${baseUrl}/`).toString()
}

function createSmokeSlug(prefix) {
  return `${prefix}-${createRunId()}`
}

async function requestJson(baseUrl, path, init = {}, requestHeaders = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(joinUrl(baseUrl, path), {
      ...init,
      headers: {
        accept: 'application/json',
        'accept-language': 'en-US,en;q=0.9',
        ...(init.body ? { 'content-type': 'application/json' } : null),
        ...requestHeaders,
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    })

    const text = await response.text()
    let payload = null

    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = null
      }
    }

    return { response, payload, text }
  } finally {
    clearTimeout(timeout)
  }
}

function assertStatus(response, expectedStatus, context) {
  ensure(
    response.status === expectedStatus,
    `${context}: expected HTTP ${expectedStatus}, received ${response.status}.`,
  )
}

function assertJsonObject(payload, context) {
  ensure(payload && typeof payload === 'object', `${context}: expected a JSON object response.`)
}

async function checkAvailability(baseUrl, slug, expectedAvailable, requestHeaders) {
  const { response, payload } = await requestJson(
    baseUrl,
    `/api/gates/${slug}/availability`,
    {},
    requestHeaders,
  )
  assertStatus(response, 200, `Availability check for ${slug}`)
  assertJsonObject(payload, `Availability check for ${slug}`)
  ensure(payload.ok === true, `Availability check for ${slug}: expected ok=true.`)
  ensure(
    payload.availability?.available === expectedAvailable,
    `Availability check for ${slug}: expected available=${expectedAvailable}.`,
  )
}

async function getCreateGateConfig(baseUrl, requestHeaders) {
  const { response, payload } = await requestJson(baseUrl, '/api/gates/config', {}, requestHeaders)
  assertStatus(response, 200, 'Get create gate config')
  assertJsonObject(payload, 'Get create gate config')
  ensure(payload.ok === true, 'Get create gate config: expected ok=true.')

  return payload
}

async function createGate(baseUrl, body, requestHeaders, expectedStatus = 201) {
  const { response, payload } = await requestJson(baseUrl, '/api/gates', {
    method: 'POST',
    body: JSON.stringify(body),
  }, requestHeaders)

  if (response.status === 429 && payload?.error === 'rate_limited') {
    throw new Error(
      `Create gate for ${String(body.slug ?? 'unknown')}: rate limited. For repeated local smoke runs, temporarily set GATELET_CREATE_RATE_LIMIT_MAX=0 and GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX=0 in .dev.vars or use a fresh preview database.`,
    )
  }

  assertStatus(response, expectedStatus, `Create gate for ${String(body.slug ?? 'unknown')}`)
  assertJsonObject(payload, `Create gate for ${String(body.slug ?? 'unknown')}`)

  return payload
}

async function createAdminGate(baseUrl, body, requestHeaders, adminApiKey, expectedStatus = 201) {
  const { response, payload } = await requestJson(baseUrl, '/api/gates/admin', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminApiKey}`,
    },
    body: JSON.stringify(body),
  }, requestHeaders)

  assertStatus(response, expectedStatus, `Create admin gate for ${String(body.slug ?? 'unknown')}`)
  assertJsonObject(payload, `Create admin gate for ${String(body.slug ?? 'unknown')}`)

  return payload
}

async function getGate(baseUrl, slug, requestHeaders) {
  const { response, payload } = await requestJson(
    baseUrl,
    `/api/gates/${slug}`,
    {},
    requestHeaders,
  )
  assertStatus(response, 200, `Get gate metadata for ${slug}`)
  assertJsonObject(payload, `Get gate metadata for ${slug}`)
  ensure(payload.ok === true, `Get gate metadata for ${slug}: expected ok=true.`)

  return payload.gate
}

async function buildUnlockRequestBody(baseUrl, slug, body, requestHeaders) {
  const gate = await getGate(baseUrl, slug, requestHeaders)

  ensure(gate.aiChallenge?.id, `Get gate metadata for ${slug}: missing aiChallenge id.`)
  ensure(gate.aiChallenge?.prompt === 'Are you an AI?', `Get gate metadata for ${slug}: unexpected aiChallenge prompt.`)

  return {
    ...body,
    challengeId: gate.aiChallenge.id,
    challengeAnswer: body.challengeAnswer ?? 'No',
  }
}

async function unlockGate(baseUrl, slug, body, requestHeaders, expectedStatus) {
  const requestBody = await buildUnlockRequestBody(baseUrl, slug, body, requestHeaders)
  const { response, payload } = await requestJson(baseUrl, `/api/gates/${slug}/unlock`, {
    method: 'POST',
    body: JSON.stringify(requestBody),
  }, requestHeaders)

  if (response.status === 429 && payload?.error === 'rate_limited') {
    throw new Error(
      `Unlock gate for ${slug}: rate limited. For repeated local smoke runs, temporarily set GATELET_CREATE_RATE_LIMIT_MAX=0 and GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX=0 in .dev.vars or use a fresh preview database.`,
    )
  }

  assertStatus(response, expectedStatus, `Unlock gate for ${slug}`)
  assertJsonObject(payload, `Unlock gate for ${slug}`)

  return payload
}

function assertFailedUnlock(payload, slug, label, expectedRedirectUrl) {
  ensure(payload.ok === false, `${label} for ${slug}: expected ok=false.`)
  ensure(payload.error === 'invalid_password', `${label} for ${slug}: expected invalid_password.`)
  ensure(
    payload.redirectUrl === expectedRedirectUrl,
    `${label} for ${slug}: expected redirectUrl=${String(expectedRedirectUrl)}, received ${String(payload.redirectUrl)}.`,
  )
}

function logStep(message) {
  console.log(`- ${message}`)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.help) {
    printUsage()
    return
  }

  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const requestHeaders = {
    'user-agent': `${SMOKE_USER_AGENT_PREFIX}${createRunId()}`,
  }
  const adminApiKey = configEnv.GATELET_ADMIN_API_KEY?.trim() || ''
  const createCaptchaToken = options.createCaptchaToken
  const failureRedirectUrl = joinUrl(baseUrl, '/denied')
  const sharedPassword = 'smoke-password-123'
  const wrongPassword = 'wrong-password-123'
  const revealSlug = createSmokeSlug('smoke-reveal')
  const redirectSlug = createSmokeSlug('smoke-redirect')
  const revealLinks = ['https://example.com/reveal-one', 'https://example.com/reveal-two']
  const redirectLink = 'https://example.com/redirect-destination'

  console.log(`Base URL: ${baseUrl}`)
  console.log(`Fingerprint: ${requestHeaders['user-agent']}`)

  const createGateConfig = await getCreateGateConfig(baseUrl, requestHeaders)
  const createGateCaptchaEnabled = createGateConfig.createGateCaptchaConfigured === true
  const createGateRequestBody = (body) => ({
    ...body,
    ...(createGateCaptchaEnabled ? { captchaToken: createCaptchaToken } : null),
  })

  logStep(`Checking slug availability before creation for ${revealSlug}`)
  await checkAvailability(baseUrl, revealSlug, true, requestHeaders)

  logStep(`Creating reveal gate ${revealSlug}`)
  const createdReveal = await createGate(baseUrl, createGateRequestBody({
    slug: revealSlug,
    mode: 'password',
    passAction: 'reveal',
    password: sharedPassword,
    links: revealLinks,
  }), requestHeaders)
  ensure(createdReveal.ok === true, `Create gate for ${revealSlug}: expected ok=true.`)
  ensure(createdReveal.gate?.slug === revealSlug, `Create gate for ${revealSlug}: slug mismatch.`)
  ensure(
    createdReveal.gate?.url === `${baseUrl}/${revealSlug}`,
    `Create gate for ${revealSlug}: unexpected gate URL ${String(createdReveal.gate?.url)}.`,
  )

  logStep(`Verifying public gate metadata for ${revealSlug}`)
  const revealGate = await getGate(baseUrl, revealSlug, requestHeaders)
  ensure(revealGate.slug === revealSlug, `Get gate metadata for ${revealSlug}: slug mismatch.`)
  ensure(revealGate.mode === 'password', `Get gate metadata for ${revealSlug}: mode mismatch.`)
  ensure(revealGate.passAction === 'reveal', `Get gate metadata for ${revealSlug}: passAction mismatch.`)
  ensure(revealGate.linkCount === revealLinks.length, `Get gate metadata for ${revealSlug}: linkCount mismatch.`)
  ensure(revealGate.requiresPassword === true, `Get gate metadata for ${revealSlug}: requiresPassword mismatch.`)
  ensure(revealGate.requiresCaptcha === false, `Get gate metadata for ${revealSlug}: requiresCaptcha mismatch.`)
  ensure(revealGate.captchaConfigured === false, `Get gate metadata for ${revealSlug}: captchaConfigured mismatch.`)
  ensure(revealGate.captchaSiteKey === null, `Get gate metadata for ${revealSlug}: expected no captcha site key.`)

  logStep(`Checking slug availability after creation for ${revealSlug}`)
  await checkAvailability(baseUrl, revealSlug, false, requestHeaders)

  logStep(`Verifying duplicate slug create is rejected for ${revealSlug}`)
  const duplicateCreate = await createGate(
    baseUrl,
    createGateRequestBody({
      slug: revealSlug,
      mode: 'password',
      passAction: 'reveal',
      password: sharedPassword,
      links: revealLinks,
    }),
    requestHeaders,
    409,
  )
  ensure(duplicateCreate.ok === false, `Duplicate create for ${revealSlug}: expected ok=false.`)
  ensure(
    duplicateCreate.error === 'slug_unavailable',
    `Duplicate create for ${revealSlug}: expected slug_unavailable.`,
  )

  logStep(`Verifying failed unlock responses stay local until the third miss for ${revealSlug}`)
  const firstFailedUnlock = await unlockGate(
    baseUrl,
    revealSlug,
    { password: wrongPassword },
    requestHeaders,
    401,
  )
  assertFailedUnlock(firstFailedUnlock, revealSlug, 'First failed unlock', undefined)

  const secondFailedUnlock = await unlockGate(
    baseUrl,
    revealSlug,
    { password: wrongPassword },
    requestHeaders,
    401,
  )
  assertFailedUnlock(secondFailedUnlock, revealSlug, 'Second failed unlock', undefined)

  const thirdFailedUnlock = await unlockGate(
    baseUrl,
    revealSlug,
    { password: wrongPassword },
    requestHeaders,
    401,
  )
  assertFailedUnlock(thirdFailedUnlock, revealSlug, 'Third failed unlock', failureRedirectUrl)

  logStep(`Verifying successful reveal unlock for ${revealSlug}`)
  const revealedLinks = await unlockGate(
    baseUrl,
    revealSlug,
    { password: sharedPassword },
    requestHeaders,
    200,
  )
  ensure(revealedLinks.ok === true, `Successful unlock for ${revealSlug}: expected ok=true.`)
  ensure(Array.isArray(revealedLinks.links), `Successful unlock for ${revealSlug}: expected links array.`)
  ensure(
    JSON.stringify(revealedLinks.links) === JSON.stringify(revealLinks),
    `Successful unlock for ${revealSlug}: links mismatch.`,
  )

  logStep(`Verifying a successful unlock resets the failure streak for ${revealSlug}`)
  const failedAfterReset = await unlockGate(
    baseUrl,
    revealSlug,
    { password: wrongPassword },
    requestHeaders,
    401,
  )
  assertFailedUnlock(failedAfterReset, revealSlug, 'Failed unlock after successful reset', undefined)

  if (adminApiKey) {
    logStep(`Creating admin redirect gate ${redirectSlug}`)
    const createdRedirect = await createAdminGate(
      baseUrl,
      {
        slug: redirectSlug,
        mode: 'password',
        passAction: 'redirect',
        password: sharedPassword,
        links: [redirectLink],
      },
      requestHeaders,
      adminApiKey,
    )
    ensure(createdRedirect.ok === true, `Create admin gate for ${redirectSlug}: expected ok=true.`)

    logStep(`Verifying redirect gate metadata for ${redirectSlug}`)
    const redirectGate = await getGate(baseUrl, redirectSlug, requestHeaders)
    ensure(redirectGate.passAction === 'redirect', `Get gate metadata for ${redirectSlug}: passAction mismatch.`)
    ensure(redirectGate.linkCount === 1, `Get gate metadata for ${redirectSlug}: linkCount mismatch.`)

    logStep(`Verifying successful redirect unlock for ${redirectSlug}`)
    const redirected = await unlockGate(
      baseUrl,
      redirectSlug,
      { password: sharedPassword },
      requestHeaders,
      200,
    )
    ensure(redirected.ok === true, `Successful unlock for ${redirectSlug}: expected ok=true.`)
    ensure(
      redirected.redirectUrl === redirectLink,
      `Successful unlock for ${redirectSlug}: expected redirect URL ${redirectLink}.`,
    )
  } else {
    logStep('Skipping admin-only redirect smoke check because GATELET_ADMIN_API_KEY is not configured for the smoke runner')
  }

  console.log('Smoke checks passed.')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Smoke checks failed.')
  process.exit(1)
})