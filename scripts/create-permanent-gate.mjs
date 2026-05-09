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

    values[key] = value.replace(/^(["'])(.*)\1$/u, '$2')
  }

  return values
}

const configEnv = {
  ...readLocalDevVars(),
  ...process.env,
}

const DEFAULT_BASE_URL = configEnv.GATELET_ADMIN_BASE_URL?.trim() || 'http://127.0.0.1:8788'
const REQUEST_TIMEOUT_MS = 15000

function printUsage() {
  console.log(`Create a permanent Gatelet gate from the console

Usage:
  npm run gate:create:permanent -- --slug <slug> --password <password> --link <url> [options]

Options:
  --base-url <url>                    Gatelet base URL.
                                     Default: ${DEFAULT_BASE_URL}
  --slug <slug>                       Required gate slug.
  --mode <mode>                       Gate mode: password, captcha, or captcha_password.
                                     Default: password
  --pass-action <action>              Pass action: reveal or redirect.
                                     Default: reveal
  --password <password>               Password for password-based modes.
  --link <url>                        Destination URL. Repeat for multiple links.
  --help                              Show this help message.

Environment variables:
  GATELET_ADMIN_API_KEY               Required admin API key.
  GATELET_ADMIN_BASE_URL              Optional default base URL.

Examples:
  npm run gate:create:permanent -- --slug evergreen --password replace-me --link https://example.com/forever
  npm run gate:create:permanent -- --slug whatsapp --pass-action redirect --password replace-me --link https://chat.whatsapp.com/abc
  npm run gate:create:permanent -- --base-url https://gatelet.app --slug private-docs --password replace-me --link https://example.com/a --link https://example.com/b
`)
}

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    slug: '',
    mode: 'password',
    passAction: 'reveal',
    password: '',
    links: [],
    help: false,
  }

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

    if (argument === '--slug') {
      options.slug = argv[index + 1]?.trim() || ''
      index += 1
      continue
    }

    if (argument === '--mode') {
      options.mode = argv[index + 1]?.trim() || ''
      index += 1
      continue
    }

    if (argument === '--pass-action') {
      options.passAction = argv[index + 1]?.trim() || ''
      index += 1
      continue
    }

    if (argument === '--password') {
      options.password = argv[index + 1] ?? ''
      index += 1
      continue
    }

    if (argument === '--link') {
      const link = argv[index + 1]?.trim() || ''
      options.links.push(link)
      index += 1
      continue
    }

    throw new Error(`Unknown argument: ${argument}`)
  }

  return options
}

function normalizeBaseUrl(value) {
  ensure(value, 'Base URL required. Pass --base-url or set GATELET_ADMIN_BASE_URL.')

  const url = new URL(value)
  url.pathname = url.pathname.replace(/\/+$/g, '')
  url.search = ''
  url.hash = ''

  return url.toString().replace(/\/+$/g, '')
}

function validateOptions(options) {
  ensure(options.slug, 'Slug required. Pass --slug <slug>.')
  ensure(options.links.length > 0, 'At least one destination URL is required. Pass --link <url>.')

  const supportedModes = new Set(['password', 'captcha', 'captcha_password'])
  ensure(
    supportedModes.has(options.mode),
    'Mode must be one of password, captcha, or captcha_password.',
  )

  const supportedPassActions = new Set(['reveal', 'redirect'])
  ensure(
    supportedPassActions.has(options.passAction),
    'Pass action must be reveal or redirect.',
  )

  if (options.mode !== 'captcha') {
    ensure(options.password.trim().length >= 4, 'Password must be at least 4 characters long.')
  }

  if (options.passAction === 'redirect') {
    ensure(options.links.length === 1, 'Immediate redirect requires exactly one --link value.')
  }
}

function buildRequestPayload(options) {
  return {
    slug: options.slug,
    mode: options.mode,
    passAction: options.passAction,
    password: options.mode === 'captcha' ? undefined : options.password,
    links: options.links,
  }
}

async function requestJson(url, init) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...init.headers,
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

async function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.help) {
    printUsage()
    return
  }

  validateOptions(options)

  const adminApiKey = configEnv.GATELET_ADMIN_API_KEY?.trim() || ''
  ensure(
    adminApiKey,
    'GATELET_ADMIN_API_KEY is required. Set it in your shell or in the local .dev.vars file before running this command.',
  )

  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const endpoint = new URL('/api/gates/admin', `${baseUrl}/`).toString()

  const { response, payload, text } = await requestJson(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminApiKey}`,
    },
    body: JSON.stringify(buildRequestPayload(options)),
  })

  if (!response.ok) {
    const message = payload?.message || payload?.error || text || `HTTP ${response.status}`
    throw new Error(`Permanent gate creation failed: ${message}`)
  }

  console.log(JSON.stringify(payload, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Permanent gate creation failed.')
  process.exitCode = 1
})