import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const LOCAL_DEV_VARS_PATH = new URL('../.dev.vars', import.meta.url)
const CREATE_PERMANENT_GATE_SCRIPT_PATH = fileURLToPath(
  new URL('./create-permanent-gate.mjs', import.meta.url),
)
const DEFAULT_BASE_URL = 'http://127.0.0.1:8788'
const DEFAULT_APP_URL = 'http://127.0.0.1:5173'
const DEFAULT_SLUG = 'dev-gate'
const DEFAULT_PASSWORD = 'local-dev-123'
const DEFAULT_LINKS = [
  'https://example.com/gatelet-dev-preview',
  'https://example.com/gatelet-dev-preview-2',
]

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

function hasTurnstileKeys() {
  const siteKey = configEnv.TURNSTILE_SITE_KEY?.trim() ?? ''
  const secretKey = configEnv.TURNSTILE_SECRET_KEY?.trim() ?? ''

  return siteKey.length > 0 && secretKey.length > 0
}

function getDefaultMode() {
  return hasTurnstileKeys() ? 'captcha_password' : 'password'
}

function printUsage() {
  console.log(`Seed or refresh a predictable local Gatelet gate for UI development

Usage:
  npm run gate:seed:local-dev
  npm run gate:seed:local-dev -- --slug mobile-lab --mode password --password local-dev-123

Options:
  --base-url <url>                    Local Pages base URL.
                                     Default: ${DEFAULT_BASE_URL}
  --app-url <url>                     Local Vite app URL for the printed browser link.
                                     Default: ${DEFAULT_APP_URL}
  --slug <slug>                       Local gate slug.
                                     Default: ${DEFAULT_SLUG}
  --mode <mode>                       Gate mode: password, captcha, or captcha_password.
                                     Default: ${getDefaultMode()}
  --password <password>               Password for password-based modes.
                                     Default: ${DEFAULT_PASSWORD}
  --link <url>                        Destination URL. Repeat for multiple links.
  --help                              Show this help message.

Notes:
  - This command deletes the existing local gate for the chosen slug from the local D1 database.
  - Start npm run dev or npm run preview:cf before running it.
  - The gate is recreated through the admin API, so GATELET_ADMIN_API_KEY must be available in your shell or .dev.vars.
`)
}

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function parseArgs(argv) {
  const options = {
    baseUrl: configEnv.GATELET_ADMIN_BASE_URL?.trim() || DEFAULT_BASE_URL,
    appUrl: configEnv.GATELET_DEV_APP_URL?.trim() || DEFAULT_APP_URL,
    slug: DEFAULT_SLUG,
    mode: getDefaultMode(),
    password: DEFAULT_PASSWORD,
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

    if (argument === '--app-url') {
      options.appUrl = argv[index + 1]?.trim() || ''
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

    if (argument === '--password') {
      options.password = argv[index + 1] ?? ''
      index += 1
      continue
    }

    if (argument === '--link') {
      const link = argv[index + 1]?.trim() || ''

      if (link) {
        options.links.push(link)
      }

      index += 1
      continue
    }

    throw new Error(`Unknown argument: ${argument}`)
  }

  return options
}

function normalizeUrl(value, label) {
  ensure(value, `${label} is required.`)

  const url = new URL(value)
  url.pathname = url.pathname.replace(/\/+$/g, '')
  url.search = ''
  url.hash = ''

  return url.toString().replace(/\/+$/g, '')
}

function validateOptions(options) {
  ensure(options.slug, 'Slug is required.')

  const supportedModes = new Set(['password', 'captcha', 'captcha_password'])
  ensure(
    supportedModes.has(options.mode),
    'Mode must be one of password, captcha, or captcha_password.',
  )

  if (options.mode !== 'captcha') {
    ensure(
      options.password.trim().length >= 8,
      'Password must be at least 8 characters long for password-based modes.',
    )
  }
}

function escapeSqlLiteral(value) {
  return value.replace(/'/g, "''")
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: process.env,
      stdio: 'pipe',
      ...options,
    })

    let stdout = ''
    let stderr = ''

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk)
    })

    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk)
    })

    child.on('error', reject)

    child.on('exit', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr })
        return
      }

      const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
      reject(new Error(output || `Command failed with exit code ${String(code ?? 1)}.`))
    })
  })
}

async function assertLocalPagesRuntime(baseUrl) {
  const healthUrl = new URL('/api/health', `${baseUrl}/`).toString()

  try {
    const response = await fetch(healthUrl, {
      headers: {
        accept: 'application/json',
      },
    })

    if (response.ok) {
      return
    }
  } catch {
    // Fall through to the explicit error below.
  }

  throw new Error(
    `Local Pages runtime is not reachable at ${baseUrl}. Start npm run dev or npm run preview:cf first.`,
  )
}

async function cleanupLocalGate(slug) {
  const escapedSlug = escapeSqlLiteral(slug)
  const cleanupSql = [
    'PRAGMA foreign_keys = ON;',
    `DELETE FROM gate_unlock_challenges WHERE gate_id IN (SELECT id FROM gates WHERE slug = '${escapedSlug}');`,
    `DELETE FROM gate_links WHERE gate_id IN (SELECT id FROM gates WHERE slug = '${escapedSlug}');`,
    `DELETE FROM access_events WHERE gate_id IN (SELECT id FROM gates WHERE slug = '${escapedSlug}');`,
    `DELETE FROM gates WHERE slug = '${escapedSlug}';`,
  ].join(' ')

  let tempDir = ''

  try {
    tempDir = await mkdtemp(join(tmpdir(), 'gatelet-local-dev-'))
    const sqlFilePath = join(tempDir, 'seed-reset.sql')
    await writeFile(sqlFilePath, `${cleanupSql}\n`, 'utf8')

    const command = `npx wrangler d1 execute gatelet --local -c wrangler.jsonc --file "${sqlFilePath}"`
    await runCommand(command, [], { shell: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Local gate cleanup failed.'

    if (message.toLowerCase().includes('no such table')) {
      throw new Error(
        'Local database schema is missing. Run npm run db:migrate:local before seeding the local dev gate.',
      )
    }

    throw new Error(`Local gate cleanup failed: ${message}`)
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  }
}

async function createLocalGate(options) {
  const createArgs = [
    CREATE_PERMANENT_GATE_SCRIPT_PATH,
    '--base-url',
    options.baseUrl,
    '--slug',
    options.slug,
    '--mode',
    options.mode,
    '--pass-action',
    'reveal',
  ]

  if (options.mode !== 'captcha') {
    createArgs.push('--password', options.password)
  }

  for (const link of options.links) {
    createArgs.push('--link', link)
  }

  try {
    await runCommand(process.execPath, createArgs)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Local gate creation failed.'

    if (message.includes('GATELET_ADMIN_API_KEY')) {
      throw new Error(
        'GATELET_ADMIN_API_KEY is missing. Add it to your shell or local .dev.vars before seeding the local dev gate.',
      )
    }

    if (message.toLowerCase().includes('fetch failed') || message.toLowerCase().includes('econnrefused')) {
      throw new Error(
        `Local Pages runtime is not reachable at ${options.baseUrl}. Start npm run dev or npm run preview:cf first.`,
      )
    }

    throw new Error(`Local gate creation failed: ${message}`)
  }
}

async function main() {
  const rawOptions = parseArgs(process.argv.slice(2))

  if (rawOptions.help) {
    printUsage()
    return
  }

  validateOptions(rawOptions)

  const options = {
    ...rawOptions,
    baseUrl: normalizeUrl(rawOptions.baseUrl, 'Base URL'),
    appUrl: normalizeUrl(rawOptions.appUrl, 'App URL'),
    links: rawOptions.links.length > 0 ? rawOptions.links : DEFAULT_LINKS,
  }

  await assertLocalPagesRuntime(options.baseUrl)
  await cleanupLocalGate(options.slug)
  await createLocalGate(options)

  console.log(`Seeded local dev gate: ${options.slug}`)
  console.log(`App URL: ${options.appUrl}/${options.slug}`)
  console.log(`Pages URL: ${options.baseUrl}/${options.slug}`)
  console.log(`Mode: ${options.mode}`)

  if (options.mode !== 'captcha') {
    console.log(`Password: ${options.password}`)
  }

  console.log(`Links: ${options.links.join(', ')}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Local dev gate seeding failed.')
  process.exitCode = 1
})