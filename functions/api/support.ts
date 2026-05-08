import { errorResponse, type GateletEnv } from '../../lib/gates'

const DEFAULT_SUPPORT_CURRENCY = 'usd'
const STRIPE_SOURCE_METADATA = 'gatelet_support'

type SupportConfigPayload = {
  ok: true
  support: {
    coverage: SupportCoverage | null
    publishableKey: string | null
    monthlyAvailable: boolean
    oneTimeAvailable: boolean
  }
}

type SupportCheckoutMode = 'monthly' | 'one_time'

type SupportCoverage = {
  monthLabel: string
  currency: string
  monthlyCostCents: number
  raisedCents: number
  remainingCents: number
  surplusCents: number
  oneTimeCents: number
  monthlyCents: number
  oneTimeTransactions: number
  monthlyTransactions: number
  totalTransactions: number
  coverageRatio: number
  coveragePercent: number
  inTheRed: boolean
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
    data?: Array<{
      price?: {
        id?: string | null
      } | null
    }>
  }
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

function getMonthLabel(date: Date) {
  return new Intl.DateTimeFormat('en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function getMonthStartTimestamp(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000
}

function getSupportConfig(env: GateletEnv) {
  const publishableKey = getConfiguredPublishableKey(env.STRIPE_PUBLISHABLE_KEY)
  const secretKey = getConfiguredSecretKey(env.STRIPE_SECRET_KEY)
  const currency = getConfiguredCurrency(env.GATELET_SUPPORT_CURRENCY)
  const monthlyCostCents = getConfiguredCostCents(env.GATELET_SUPPORT_MONTHLY_COST_CENTS)
  const monthlyPriceId = getConfiguredPriceId(env.STRIPE_SUPPORT_MONTHLY_PRICE_ID)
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
  const monthStartTimestamp = getMonthStartTimestamp(now)
  const stripeParams = [['created[gte]', String(monthStartTimestamp)]] as Array<[string, string]>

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

  const monthlyInvoices = invoices.filter((invoice) => {
    const invoiceCurrency = invoice.currency?.toLowerCase() ?? supportConfig.currency
    const hasMatchingPrice = invoice.lines?.data?.some(
      (line) => line.price?.id === supportConfig.monthlyPriceId,
    ) ?? false

    return (
      hasMatchingPrice &&
      invoiceCurrency === supportConfig.currency &&
      typeof invoice.amount_paid === 'number' &&
      invoice.amount_paid > 0
    )
  })

  const oneTimeCents = oneTimeSessions.reduce(
    (total, session) => total + (session.amount_total ?? 0),
    0,
  )
  const monthlyCents = monthlyInvoices.reduce(
    (total, invoice) => total + (invoice.amount_paid ?? 0),
    0,
  )
  const raisedCents = oneTimeCents + monthlyCents
  const remainingCents = Math.max(supportConfig.monthlyCostCents - raisedCents, 0)
  const surplusCents = Math.max(raisedCents - supportConfig.monthlyCostCents, 0)
  const coverageRatio = raisedCents / supportConfig.monthlyCostCents

  return {
    monthLabel: getMonthLabel(now),
    currency: supportConfig.currency,
    monthlyCostCents: supportConfig.monthlyCostCents,
    raisedCents,
    remainingCents,
    surplusCents,
    oneTimeCents,
    monthlyCents,
    oneTimeTransactions: oneTimeSessions.length,
    monthlyTransactions: monthlyInvoices.length,
    totalTransactions: oneTimeSessions.length + monthlyInvoices.length,
    coverageRatio,
    coveragePercent: Math.round(coverageRatio * 100),
    inTheRed: raisedCents < supportConfig.monthlyCostCents,
  } satisfies SupportCoverage
}

export async function onRequestGet(context: HandlerContext) {
  const supportConfig = getSupportConfig(context.env)
  const coverage = await getSupportCoverage(supportConfig).catch(() => null)

  const payload: SupportConfigPayload = {
    ok: true,
    support: {
      coverage,
      publishableKey:
        supportConfig.monthlyAvailable || supportConfig.oneTimeAvailable
          ? supportConfig.publishableKey
          : null,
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
    return errorResponse(
      502,
      'support_checkout_failed',
      error instanceof Error
        ? error.message
        : 'Support checkout could not be created.',
    )
  }
}