import {
  checkRequestRateLimit,
  errorResponse,
  rateLimitResponse,
  type GateletDatabase,
  type GateletEnv,
} from '../../lib/gates'

const DEFAULT_SUPPORT_CURRENCY = 'eur'
const STRIPE_SOURCE_METADATA = 'gatelet_support'
const DEFAULT_SUPPORT_CACHE_MINUTES = 15
const MAX_SUPPORT_CACHE_MINUTES = 24 * 60
const SUPPORT_REFRESH_LOCK_SECONDS = 30
const SUPPORT_REFRESH_FAILURE_BACKOFF_SECONDS = 60

type SupportConfigPayload = {
  ok: true
  support: {
    coverage: SupportCoverage | null
    publishableKey: string | null
    recurringLabel: string | null
    monthlyAvailable: boolean
    oneTimeAvailable: boolean
  }
}

type SupportCheckoutMode = 'monthly' | 'one_time'

type SupportCoverage = {
  windowLabel: string
  currency: string
  monthlyCostCents: number
  annualCostCents: number
  raisedCents: number
  balanceCents: number
  deficitCents: number
  surplusCents: number
  oneTimeCents: number
  recurringCents: number
  oneTimeTransactions: number
  recurringTransactions: number
  totalTransactions: number
  coverageRatio: number
  coveragePercent: number
  inTheRed: boolean
  recurringLabel: string
  yearsFunded: number
}

type SupportCheckoutPayload = {
  ok: true
  checkout: {
    clientSecret: string
    mode: SupportCheckoutMode
  }
}

type StripeCheckoutSession = {
  amount_total?: number | null
  client_secret?: string | null
  currency?: string | null
  id?: string
  metadata?: Record<string, string | undefined>
  payment_status?: string | null
}

type StripeErrorPayload = {
  error?: {
    message?: string
  }
}

type StripeInvoice = {
  amount_paid?: number | null
  currency?: string | null
  id?: string
  lines?: {
    data?: StripeInvoiceLine[]
  }
}

type StripePrice = {
  id?: string
  recurring?: {
    interval?: 'day' | 'week' | 'month' | 'year' | null
    interval_count?: number | null
  } | null
}

type StripeInvoiceLine = {
  amount?: number | null
  period?: {
    start?: number | null
    end?: number | null
  } | null
  price?: StripePrice | null
}

type StripeListResponse<T extends { id?: string }> = {
  data?: T[]
  has_more?: boolean
}

type SupportCheckoutRequest = {
  mode?: unknown
}

type HandlerContext = {
  env: GateletEnv
  request?: Request
}

type SupportSnapshot = {
  coverage: SupportCoverage | null
  recurringLabel: string | null
}

type SupportCacheRow = {
  payload: string
  fetched_at: number | string
  refresh_lock_until: number | string
}

function getConfiguredPublishableKey(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue) {
    return null
  }

  return trimmedValue.startsWith('pk_') ? trimmedValue : null
}

function getConfiguredPriceId(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue) {
    return null
  }

  return trimmedValue.startsWith('price_') ? trimmedValue : null
}

function getConfiguredSecretKey(value: string | undefined) {
  const trimmedValue = value?.trim()

  if (!trimmedValue) {
    return null
  }

  return trimmedValue.startsWith('sk_') ? trimmedValue : null
}

function getConfiguredCurrency(value: string | undefined) {
  const trimmedValue = value?.trim().toLowerCase() ?? ''

  if (!trimmedValue) {
    return DEFAULT_SUPPORT_CURRENCY
  }

  return /^[a-z]{3}$/.test(trimmedValue) ? trimmedValue : DEFAULT_SUPPORT_CURRENCY
}

function getConfiguredCostCents(value: string | undefined) {
  const trimmedValue = value?.trim() ?? ''

  if (!trimmedValue) {
    return null
  }

  const parsedValue = Number.parseInt(trimmedValue, 10)

  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    return null
  }

  return parsedValue
}

function getRollingWindowStartTimestamp(date: Date) {
  const windowStart = new Date(date)
  windowStart.setUTCFullYear(windowStart.getUTCFullYear() - 1)

  return Math.floor(windowStart.getTime() / 1000)
}

function getRecurringSupportLabel(price: StripePrice | null | undefined) {
  const interval = price?.recurring?.interval ?? null
  const intervalCount =
    typeof price?.recurring?.interval_count === 'number' && price.recurring.interval_count > 0
      ? price.recurring.interval_count
      : 1

  switch (interval) {
    case 'year':
      return intervalCount === 1 ? 'Yearly support' : `Every ${intervalCount} years`
    case 'month':
      return intervalCount === 1 ? 'Monthly support' : `Every ${intervalCount} months`
    case 'week':
      return intervalCount === 1 ? 'Weekly support' : `Every ${intervalCount} weeks`
    case 'day':
      return intervalCount === 1 ? 'Daily support' : `Every ${intervalCount} days`
    default:
      return 'Recurring support'
  }
}

function getRecurringInvoiceContributionCents(
  invoiceAmountPaid: number,
  matchingLines: StripeInvoiceLine[],
) {
  return matchingLines.reduce((total, line) => {
    const baseAmount =
      typeof line.amount === 'number' && line.amount > 0
        ? line.amount
        : matchingLines.length === 1 && invoiceAmountPaid > 0
          ? invoiceAmountPaid
          : 0

    if (baseAmount <= 0) {
      return total
    }

    return total + baseAmount
  }, 0)
}

function getSupportConfig(env: GateletEnv) {
  const publishableKey = getConfiguredPublishableKey(env.STRIPE_PUBLISHABLE_KEY)
  const secretKey = getConfiguredSecretKey(env.STRIPE_SECRET_KEY)
  const currency = getConfiguredCurrency(env.GATELET_SUPPORT_CURRENCY)
  const monthlyCostCents = getConfiguredCostCents(env.GATELET_SUPPORT_MONTHLY_COST_CENTS)
  const monthlyPriceId = getConfiguredPriceId(
    env.STRIPE_SUPPORT_RECURRING_PRICE_ID ?? env.STRIPE_SUPPORT_MONTHLY_PRICE_ID,
  )
  const oneTimePriceId = getConfiguredPriceId(env.STRIPE_SUPPORT_ONE_TIME_PRICE_ID)

  return {
    currency,
    monthlyCostCents,
    publishableKey,
    secretKey,
    monthlyPriceId,
    oneTimePriceId,
    monthlyAvailable: Boolean(publishableKey && secretKey && monthlyPriceId),
    oneTimeAvailable: Boolean(publishableKey && secretKey && oneTimePriceId),
  }
}

async function readJsonBody(request: Request) {
  try {
    return (await request.json()) as SupportCheckoutRequest
  } catch {
    return null
  }
}

async function createStripeCheckoutSession(
  secretKey: string,
  mode: SupportCheckoutMode,
  priceId: string,
) {
  const payload = new URLSearchParams({
    mode: mode === 'monthly' ? 'subscription' : 'payment',
    ui_mode: 'embedded_page',
    redirect_on_completion: 'never',
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': '1',
    'metadata[source]': STRIPE_SOURCE_METADATA,
    'metadata[support_mode]': mode,
  })

  if (mode === 'one_time') {
    payload.set('customer_creation', 'always')
    payload.set('payment_intent_data[metadata][source]', STRIPE_SOURCE_METADATA)
    payload.set('payment_intent_data[metadata][support_mode]', mode)
    payload.set('payment_intent_data[metadata][support_price_id]', priceId)
  } else {
    payload.set('subscription_data[metadata][source]', STRIPE_SOURCE_METADATA)
    payload.set('subscription_data[metadata][support_mode]', mode)
    payload.set('subscription_data[metadata][support_price_id]', priceId)
  }

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secretKey}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: payload,
  })

  const rawPayload = (await response.json().catch(() => null)) as
    | StripeCheckoutSession
    | StripeErrorPayload
    | null

  if (!response.ok) {
    const message = rawPayload && 'error' in rawPayload
      ? rawPayload.error?.message
      : undefined

    throw new Error(message ?? 'Stripe checkout could not be created.')
  }

  const clientSecret = rawPayload && 'client_secret' in rawPayload
    ? rawPayload.client_secret?.trim()
    : undefined

  if (!clientSecret) {
    throw new Error('Stripe checkout did not return a client secret.')
  }

  return clientSecret
}

async function readStripePayload<T>(response: Response) {
  return (await response.json().catch(() => null)) as T | StripeErrorPayload | null
}

async function getStripePrice(secretKey: string, priceId: string): Promise<StripePrice | null> {
  const response = await fetch(`https://api.stripe.com/v1/prices/${encodeURIComponent(priceId)}`, {
    headers: {
      authorization: `Bearer ${secretKey}`,
    },
  })

  const rawPayload = await readStripePayload<StripePrice>(response)

  if (!response.ok) {
    const message = rawPayload && 'error' in rawPayload
      ? rawPayload.error?.message
      : undefined

    throw new Error(message ?? 'Stripe recurring support price could not be loaded.')
  }

  if (!rawPayload || 'error' in rawPayload) {
    return null
  }

  const price = rawPayload as StripePrice

  return price
}

async function listStripeCollection<T extends { id?: string }>(
  secretKey: string,
  path: string,
  params: Array<[string, string]>,
) {
  const items: T[] = []
  let startingAfter: string | null = null

  while (true) {
    const searchParams = new URLSearchParams(params)
    searchParams.set('limit', '100')

    if (startingAfter) {
      searchParams.set('starting_after', startingAfter)
    }

    const response = await fetch(`https://api.stripe.com/v1/${path}?${searchParams.toString()}`, {
      headers: {
        authorization: `Bearer ${secretKey}`,
      },
    })

    const rawPayload = await readStripePayload<StripeListResponse<T>>(response)

    if (!response.ok) {
      const message = rawPayload && 'error' in rawPayload
        ? rawPayload.error?.message
        : undefined

      throw new Error(message ?? 'Stripe support data could not be loaded.')
    }

    const pageItems = rawPayload && 'data' in rawPayload && Array.isArray(rawPayload.data)
      ? rawPayload.data
      : []

    items.push(...pageItems)

    const hasMore = rawPayload && 'has_more' in rawPayload ? rawPayload.has_more === true : false

    if (!hasMore || pageItems.length === 0) {
      break
    }

    startingAfter = pageItems[pageItems.length - 1]?.id ?? null

    if (!startingAfter) {
      break
    }
  }

  return items
}

async function getSupportCoverage(supportConfig: ReturnType<typeof getSupportConfig>) {
  if (!supportConfig.secretKey || !supportConfig.monthlyCostCents) {
    return null
  }

  if (!supportConfig.oneTimePriceId && !supportConfig.monthlyPriceId) {
    return null
  }

  const now = new Date()
  const rollingWindowStartTimestamp = getRollingWindowStartTimestamp(now)
  const currentTimestamp = Math.floor(now.getTime() / 1000)
  const annualCostCents = supportConfig.monthlyCostCents * 12
  const stripeParams = [
    ['created[gte]', String(rollingWindowStartTimestamp)],
    ['created[lte]', String(currentTimestamp)],
  ] as Array<[string, string]>

  const [sessions, invoices] = await Promise.all([
    supportConfig.oneTimePriceId
      ? listStripeCollection<StripeCheckoutSession>(
          supportConfig.secretKey,
          'checkout/sessions',
          [...stripeParams, ['status', 'complete']],
        )
      : Promise.resolve([] as StripeCheckoutSession[]),
    supportConfig.monthlyPriceId
      ? listStripeCollection<StripeInvoice>(
          supportConfig.secretKey,
          'invoices',
          [...stripeParams, ['status', 'paid'], ['expand[]', 'data.lines.data.price']],
        )
      : Promise.resolve([] as StripeInvoice[]),
  ])

  const oneTimeSessions = sessions.filter((session) => {
    const sessionCurrency = session.currency?.toLowerCase() ?? supportConfig.currency

    return (
      session.payment_status === 'paid' &&
      session.metadata?.source === STRIPE_SOURCE_METADATA &&
      session.metadata?.support_mode === 'one_time' &&
      sessionCurrency === supportConfig.currency &&
      typeof session.amount_total === 'number' &&
      session.amount_total > 0
    )
  })

  const recurringInvoices = invoices.flatMap((invoice) => {
    const invoiceCurrency = invoice.currency?.toLowerCase() ?? supportConfig.currency
    const matchingLines = invoice.lines?.data?.filter(
      (line) => line.price?.id === supportConfig.monthlyPriceId,
    ) ?? []

    const contributionCents = getRecurringInvoiceContributionCents(
      invoice.amount_paid ?? 0,
      matchingLines,
    )

    if (
      matchingLines.length === 0 ||
      invoiceCurrency !== supportConfig.currency ||
      typeof invoice.amount_paid !== 'number' ||
      invoice.amount_paid <= 0 ||
      contributionCents <= 0
    ) {
      return []
    }

    return [{
      contributionCents,
      recurringLabel: getRecurringSupportLabel(matchingLines[0]?.price),
    }]
  })

  const oneTimeCents = oneTimeSessions.reduce(
    (total, session) => total + (session.amount_total ?? 0),
    0,
  )
  const recurringCents = recurringInvoices.reduce(
    (total, invoice) => total + invoice.contributionCents,
    0,
  )
  const raisedCents = oneTimeCents + recurringCents
  const balanceCents = raisedCents - annualCostCents
  const deficitCents = Math.max(-balanceCents, 0)
  const surplusCents = Math.max(balanceCents, 0)
  const coverageRatio = raisedCents / annualCostCents
  const yearsFunded = surplusCents / annualCostCents

  return {
    windowLabel: 'Last 12 months',
    currency: supportConfig.currency,
    monthlyCostCents: supportConfig.monthlyCostCents,
    annualCostCents,
    raisedCents,
    balanceCents,
    deficitCents,
    surplusCents,
    oneTimeCents,
    recurringCents,
    oneTimeTransactions: oneTimeSessions.length,
    recurringTransactions: recurringInvoices.length,
    totalTransactions: oneTimeSessions.length + recurringInvoices.length,
    coverageRatio,
    coveragePercent: Math.round(coverageRatio * 100),
    inTheRed: balanceCents < 0,
    recurringLabel: recurringInvoices[0]?.recurringLabel ?? 'Recurring support',
    yearsFunded,
  } satisfies SupportCoverage
}

async function loadSupportSnapshot(
  supportConfig: ReturnType<typeof getSupportConfig>,
) {
  let failed = false
  const [coverage, recurringPrice] = await Promise.all([
    getSupportCoverage(supportConfig).catch(() => {
      failed = true
      return null
    }),
    supportConfig.secretKey && supportConfig.monthlyPriceId
      ? getStripePrice(supportConfig.secretKey, supportConfig.monthlyPriceId).catch(() => {
          failed = true
          return null
        })
      : Promise.resolve(null),
  ])

  return {
    failed,
    snapshot: {
      coverage,
      recurringLabel: supportConfig.monthlyAvailable
        ? getRecurringSupportLabel(recurringPrice)
        : null,
    } satisfies SupportSnapshot,
  }
}

function parseSupportSnapshot(payload: string | undefined | null): SupportSnapshot | null {
  if (!payload) {
    return null
  }

  try {
    const parsed = JSON.parse(payload) as SupportSnapshot

    return parsed && typeof parsed === 'object' && 'coverage' in parsed ? parsed : null
  } catch {
    return null
  }
}

function getSupportCacheSeconds(env: GateletEnv) {
  const parsed = Number(env.GATELET_SUPPORT_CACHE_MINUTES?.trim() ?? '')

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_SUPPORT_CACHE_MINUTES) {
    return DEFAULT_SUPPORT_CACHE_MINUTES * 60
  }

  return parsed * 60
}

/**
 * Listing a year of Stripe sessions and invoices is expensive, so the result is
 * shared through D1 for GATELET_SUPPORT_CACHE_MINUTES. One request at a time
 * wins a short refresh lock; everyone else is served the previous value, and a
 * Stripe failure keeps the stale value instead of hammering Stripe again.
 */
async function getCachedSupportSnapshot(
  db: GateletDatabase,
  env: GateletEnv,
  supportConfig: ReturnType<typeof getSupportConfig>,
): Promise<SupportSnapshot> {
  const cacheKey = [
    'coverage',
    supportConfig.currency,
    supportConfig.monthlyCostCents ?? '',
    supportConfig.monthlyPriceId ?? '',
    supportConfig.oneTimePriceId ?? '',
  ].join(':')

  try {
    const nowSeconds = Math.floor(Date.now() / 1000)
    const row = await db
      .prepare(
        `SELECT payload, fetched_at, refresh_lock_until
         FROM support_cache
         WHERE cache_key = ?
         LIMIT 1`,
      )
      .bind(cacheKey)
      .first<SupportCacheRow>()
    const cached = parseSupportSnapshot(row?.payload)

    if (cached && nowSeconds - Number(row?.fetched_at ?? 0) < getSupportCacheSeconds(env)) {
      return cached
    }

    const claimed = await db
      .prepare(
        `INSERT INTO support_cache (cache_key, payload, fetched_at, refresh_lock_until)
         VALUES (?, '', 0, ?)
         ON CONFLICT(cache_key) DO UPDATE SET refresh_lock_until = excluded.refresh_lock_until
         WHERE support_cache.refresh_lock_until <= ?
         RETURNING cache_key`,
      )
      .bind(cacheKey, nowSeconds + SUPPORT_REFRESH_LOCK_SECONDS, nowSeconds)
      .first<{ cache_key: string }>()

    if (!claimed) {
      return cached ?? { coverage: null, recurringLabel: null }
    }

    const { failed, snapshot } = await loadSupportSnapshot(supportConfig)

    if (failed) {
      await db
        .prepare('UPDATE support_cache SET refresh_lock_until = ? WHERE cache_key = ?')
        .bind(nowSeconds + SUPPORT_REFRESH_FAILURE_BACKOFF_SECONDS, cacheKey)
        .run()

      return cached ?? snapshot
    }

    await db
      .prepare(
        `UPDATE support_cache
         SET payload = ?, fetched_at = ?, refresh_lock_until = 0
         WHERE cache_key = ?`,
      )
      .bind(JSON.stringify(snapshot), nowSeconds, cacheKey)
      .run()

    return snapshot
  } catch (error) {
    console.error('Gatelet support cache unavailable', error)

    return (await loadSupportSnapshot(supportConfig)).snapshot
  }
}

export async function onRequestGet(context: HandlerContext) {
  const db = context.env.GATELET_DB

  if (db && context.request) {
    const rateLimit = await checkRequestRateLimit(db, context.request, context.env, 'support_read')

    if (rateLimit.limited) {
      return rateLimitResponse(
        'Too many requests from this client. Try again shortly.',
        rateLimit.retryAfterSeconds,
      )
    }
  }

  const supportConfig = getSupportConfig(context.env)
  const { coverage, recurringLabel } =
    db && supportConfig.secretKey
      ? await getCachedSupportSnapshot(db, context.env, supportConfig)
      : (await loadSupportSnapshot(supportConfig)).snapshot

  const payload: SupportConfigPayload = {
    ok: true,
    support: {
      coverage: coverage
        ? {
            ...coverage,
            recurringLabel: recurringLabel ?? coverage.recurringLabel,
          }
        : null,
      publishableKey:
        supportConfig.monthlyAvailable || supportConfig.oneTimeAvailable
          ? supportConfig.publishableKey
          : null,
      recurringLabel,
      monthlyAvailable: supportConfig.monthlyAvailable,
      oneTimeAvailable: supportConfig.oneTimeAvailable,
    },
  }

  return Response.json(payload)
}

export async function onRequestPost(context: HandlerContext) {
  if (!context.request) {
    return errorResponse(500, 'request_unavailable', 'Support checkout request unavailable.')
  }

  const db = context.env.GATELET_DB

  if (db) {
    const rateLimit = await checkRequestRateLimit(
      db,
      context.request,
      context.env,
      'support_checkout',
    )

    if (rateLimit.limited) {
      return rateLimitResponse(
        'Too many checkout attempts from this client. Try again later.',
        rateLimit.retryAfterSeconds,
      )
    }
  }

  const body = await readJsonBody(context.request)

  if (!body) {
    return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.')
  }

  const mode = body.mode === 'monthly' || body.mode === 'one_time'
    ? body.mode
    : null

  if (!mode) {
    return errorResponse(400, 'invalid_support_mode', 'Choose a valid support option.')
  }

  const supportConfig = getSupportConfig(context.env)

  if (!supportConfig.secretKey || !supportConfig.publishableKey) {
    return errorResponse(
      503,
      'support_checkout_unavailable',
      'Support checkout is not configured yet.',
    )
  }

  const selectedPriceId = mode === 'monthly'
    ? supportConfig.monthlyPriceId
    : supportConfig.oneTimePriceId

  if (!selectedPriceId) {
    return errorResponse(
      503,
      'support_option_unavailable',
      'That support option is not configured yet.',
    )
  }

  try {
    const clientSecret = await createStripeCheckoutSession(
      supportConfig.secretKey,
      mode,
      selectedPriceId,
    )

    const payload: SupportCheckoutPayload = {
      ok: true,
      checkout: {
        clientSecret,
        mode,
      },
    }

    return Response.json(payload)
  } catch (error) {
    // Stripe's own error text can expose account details; keep it in the logs only.
    console.error('Gatelet support checkout failed', error)

    return errorResponse(
      502,
      'support_checkout_failed',
      'Support checkout could not be created. Try again later.',
    )
  }
}