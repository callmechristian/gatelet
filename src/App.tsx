import { useEffect, useRef, useState } from 'react'
import './App.css'
import { buildPageMetadata } from '../lib/metadata'

type GateMode = 'captcha' | 'password' | 'captcha_password'
type PassAction = 'reveal' | 'redirect'

type ApiError = {
  ok: false
  error: string
  message: string
  redirectUrl?: string
}

type CreatedGate = {
  slug: string
  mode: GateMode
  passAction: PassAction
  linkCount: number
  retentionDays: number | null
  expiresAt: string | null
  url: string
}

type CreateGateResponse = {
  ok: true
  gate: CreatedGate
}

type GateAvailabilityResponse = {
  ok: true
  availability: {
    available: boolean
    message: string
  }
}

type CreateGateConfigResponse = {
  ok: true
  captchaSiteKey: string | null
  createGateCaptchaConfigured: boolean
}

type PublicGate = {
  slug: string
  mode: GateMode
  passAction: PassAction
  linkCount: number
  requiresPassword: boolean
  requiresCaptcha: boolean
  captchaConfigured: boolean
  captchaSiteKey: string | null
  failureRedirectUrl: string
}

type GateLookupResponse = {
  ok: true
  gate: PublicGate
}

type GateUnlockResponse = {
  ok: true
  links?: string[]
  redirectUrl?: string
}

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

type SupportConfig = {
  coverage: SupportCoverage | null
  publishableKey: string | null
  recurringLabel: string | null
  monthlyAvailable: boolean
  oneTimeAvailable: boolean
}

type SupportConfigResponse = {
  ok: true
  support: SupportConfig
}

type SupportCheckoutMode = 'monthly' | 'one_time'

type SupportCheckoutResponse = {
  ok: true
  checkout: {
    clientSecret: string
    mode: SupportCheckoutMode
  }
}

type DeniedAdsenseConfig = {
  clientId: string | null
  slotIds: string[]
}

type DeniedConfigResponse = {
  ok: true
  denied: {
    adsense: DeniedAdsenseConfig
  }
}

type TurnstileRenderOptions = {
  sitekey: string
  theme?: 'auto' | 'light' | 'dark'
  callback?: (token: string) => void
  'expired-callback'?: () => void
  'error-callback'?: () => void
}

type TurnstileApi = {
  render(target: HTMLElement | string, options: TurnstileRenderOptions): string
  reset(widgetId?: string): void
  remove(widgetId?: string): void
}

type StripeEmbeddedCheckout = {
  mount(target: HTMLElement | string): void
  destroy(): void
}

type StripeEmbeddedCheckoutOptions = {
  fetchClientSecret: () => Promise<string>
  onComplete?: () => void | Promise<void>
}

type StripeApi = {
  createEmbeddedCheckoutPage(
    options: StripeEmbeddedCheckoutOptions,
  ): Promise<StripeEmbeddedCheckout>
}

type StripeConstructor = (publishableKey: string) => StripeApi

declare global {
  interface Window {
    Stripe?: StripeConstructor
    adsbygoogle?: Array<Record<string, unknown>>
    __gateletAdSenseLoader?: Promise<void>
    __gateletStripeLoader?: Promise<StripeConstructor>
    turnstile?: TurnstileApi
    __gateletAdSenseClientId?: string
    __gateletTurnstileLoader?: Promise<TurnstileApi>
  }
}

const MAX_LINKS = 5

const protectionModes = [
  { value: 'captcha', label: 'CAPTCHA' },
  { value: 'password', label: 'Password' },
  { value: 'captcha_password', label: 'Both' },
] satisfies Array<{ value: GateMode; label: string }>

const passActions = [
  { value: 'reveal', label: 'Reveal links' },
  { value: 'redirect', label: 'Redirect immediately' },
] satisfies Array<{ value: PassAction; label: string }>

type RetentionValue = number | 'permanent'

const retentionOptions = [
  { value: 1, label: '24 hours' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 'permanent', label: 'Permanent' },
] satisfies Array<{ value: RetentionValue; label: string }>

function createRandomSlug() {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789'
  let slug = ''

  for (let index = 0; index < 6; index += 1) {
    slug += alphabet[Math.floor(Math.random() * alphabet.length)]
  }

  return slug
}

function normalizeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const LOCKED_LINK_PROTOCOL = 'http://'

function normalizeLinkInput(value: string) {
  return value
    .trimStart()
    .replace(/^https?:\/\//i, '')
    .replace(/^\/+/g, '')
}

function buildLinkUrl(value: string) {
  const normalizedValue = normalizeLinkInput(value).trim()

  if (!normalizedValue) {
    return ''
  }

  return `${LOCKED_LINK_PROTOCOL}${normalizedValue}`
}

function formatMode(mode: GateMode) {
  switch (mode) {
    case 'captcha':
      return 'CAPTCHA'
    case 'password':
      return 'Password'
    default:
      return 'CAPTCHA + password'
  }
}

function formatPassAction(passAction: PassAction) {
  return passAction === 'redirect' ? 'Redirect' : 'Reveal'
}

function formatRetentionDays(retentionDays: number | null | 'permanent') {
  if (retentionDays === null || retentionDays === 'permanent') {
    return 'Permanent'
  }

  if (retentionDays === 1) {
    return '24 hours'
  }

  return `${retentionDays} days`
}

function getFilledLinks(values: string[]) {
  return values.map((entry) => entry.trim()).filter(Boolean)
}

function getCurrentRoute() {
  if (typeof window === 'undefined') {
    return ''
  }

  return window.location.pathname.replace(/^\/+|\/+$/g, '')
}

function getSupportReturnState() {
  if (typeof window === 'undefined') {
    return false
  }

  return new URLSearchParams(window.location.search).get('thanks') === '1'
}

function upsertDocumentMetaTag(
  attributeName: 'name' | 'property',
  attributeValue: string,
  content: string,
) {
  const selector = `meta[${attributeName}="${attributeValue}"]`
  let tag = document.head.querySelector<HTMLMetaElement>(selector)

  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attributeName, attributeValue)
    document.head.appendChild(tag)
  }

  tag.setAttribute('content', content)
}

function upsertCanonicalLink(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')

  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }

  link.setAttribute('href', href)
}

function useDocumentMetadata(pathname: string) {
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return
    }

    const metadata = buildPageMetadata(pathname, window.location.origin)

    document.title = metadata.title
    upsertDocumentMetaTag('name', 'description', metadata.description)
    upsertDocumentMetaTag('property', 'og:title', metadata.shareTitle)
    upsertDocumentMetaTag('property', 'og:description', metadata.description)
    upsertDocumentMetaTag('property', 'og:url', metadata.canonicalUrl)
    upsertDocumentMetaTag('property', 'og:image', metadata.imageUrl)
    upsertDocumentMetaTag('property', 'og:image:width', `${metadata.imageWidth}`)
    upsertDocumentMetaTag('property', 'og:image:height', `${metadata.imageHeight}`)
    upsertDocumentMetaTag('property', 'og:image:alt', metadata.imageAlt)
    upsertDocumentMetaTag('name', 'twitter:card', 'summary_large_image')
    upsertDocumentMetaTag('name', 'twitter:title', metadata.shareTitle)
    upsertDocumentMetaTag('name', 'twitter:description', metadata.description)
    upsertDocumentMetaTag('name', 'twitter:image', metadata.imageUrl)
    upsertDocumentMetaTag('name', 'twitter:image:alt', metadata.imageAlt)
    upsertCanonicalLink(metadata.canonicalUrl)
  }, [pathname])
}

// ── Donation / legal constants ────────────────────────────────────────────────
const SUPPORT_PAGE_PATH = '/support'
const HOME_PAGE_CTA_LABELS = [
  'Gate your own link ->',
  'Make bots do admin ->',
  'Put a pin in it, AIs ->',
  'Start your own gate ->',
  'Add one polite obstacle for you link ->',
  'Make scrapers work for it ->',
] as const

const SUPPORT_GATELET_CTA_LABELS = [
  'Fund AI inconvenience >',
  'Keep the bots mildly miserable >',
  'Support the AI defenses >',
  'Sponsor a polite AI obstacle >',
  'Keep the anti-AI goose salaried >',
  'Finance a little bot friction >',
  'Help maintain botless paperwork >',
  'Keep Gatelet professionally difficult >',
] as const

const SUPPORT_SURPLUS_GOOSE_LINES = [
  'The goose has started a reserve pond and is being unbearable about it.',
  'The goose is waddling around like it invented retained earnings.',
  'The goose has promoted itself to Chief Fowl Officer.',
  'The goose says the invoices have finally learned fear.',
  'The goose is calling this the grain-day fund.',
  'The goose has become smug enough to budget in honks.',
] as const

const SUPPORT_BALANCE_MILESTONES = [1, 2, 5, 25] as const
const SUPPORT_BALANCE_AXIS_MAX_YEARS = 25

const AI_QUESTION_OPTIONS = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: 'Yes' },
] as const

function pickCtaLabel(labels: readonly string[]) {
  if (!globalThis.crypto?.getRandomValues) {
    return labels[0]
  }

  const randomValue = new Uint32Array(1)
  globalThis.crypto.getRandomValues(randomValue)

  return labels[randomValue[0] % labels.length]
}

function useCtaLabel(labels: readonly string[]) {
  const [label] = useState<string>(() => pickCtaLabel(labels))

  return label
}

function useHomePageCtaLabel() {
  return useCtaLabel(HOME_PAGE_CTA_LABELS)
}

function useSupportGateletCtaLabel() {
  return useCtaLabel(SUPPORT_GATELET_CTA_LABELS)
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>
        <a href={SUPPORT_PAGE_PATH} className="footer-donate">
          Support Gatelet
        </a>
      </span>
      <span className="footer-sep" aria-hidden="true">·</span>
      <a href="/privacy">Privacy</a>
      <span className="footer-sep" aria-hidden="true">·</span>
      <a href="/terms">Terms</a>
      <span className="footer-sep" aria-hidden="true">·</span>
      <a href="/abuse">Report abuse</a>
    </footer>
  )
}

function getAppOrigin() {
  if (typeof window === 'undefined') {
    return 'https://gatelet.app'
  }

  return window.location.origin
}

async function readApiPayload<T>(response: Response) {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

function getApiErrorMessage(payload: ApiError | null, fallback: string) {
  const message = payload?.message?.trim()

  if (!message) {
    return fallback
  }

  const sanitizedMessage = message
    .replace(/\s*If you are running locally, use [^.]+\./gi, '')
    .replace(/\s*Add [A-Z0-9_]+ to wrangler\.jsonc\./gi, '')
    .trim()

  return sanitizedMessage || fallback
}

function redirectToFailurePage(payload: ApiError | null) {
  const redirectUrl = payload?.redirectUrl?.trim()

  if (!redirectUrl || typeof window === 'undefined') {
    return false
  }

  window.location.assign(redirectUrl)
  return true
}

function loadTurnstileApi() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile only loads in the browser.'))
  }

  if (window.turnstile) {
    return Promise.resolve(window.turnstile)
  }

  if (window.__gateletTurnstileLoader) {
    return window.__gateletTurnstileLoader
  }

  window.__gateletTurnstileLoader = new Promise<TurnstileApi>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"]',
    )

    const handleLoad = () => {
      if (window.turnstile) {
        resolve(window.turnstile)
        return
      }

      reject(new Error('Turnstile API unavailable.'))
    }

    const handleError = () => {
      reject(new Error('Turnstile failed to load.'))
    }

    if (existingScript) {
      existingScript.addEventListener('load', handleLoad, { once: true })
      existingScript.addEventListener('error', handleError, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.defer = true
    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    window.__gateletTurnstileLoader = undefined
    throw error
  })

  return window.__gateletTurnstileLoader
}

function loadAdSenseApi(clientId: string) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('AdSense only loads in the browser.'))
  }

  if (window.__gateletAdSenseLoader && window.__gateletAdSenseClientId === clientId) {
    return window.__gateletAdSenseLoader
  }

  const scriptSrc =
    `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[data-gatelet-adsense="true"]',
  )

  window.__gateletAdSenseClientId = clientId
  window.__gateletAdSenseLoader = new Promise<void>((resolve, reject) => {
    const handleLoad = () => resolve()
    const handleError = () => reject(new Error('AdSense failed to load.'))

    if (existingScript) {
      existingScript.addEventListener('load', handleLoad, { once: true })
      existingScript.addEventListener('error', handleError, { once: true })

      if (existingScript.dataset.loaded === 'true') {
        resolve()
      }

      return
    }

    const script = document.createElement('script')
    script.src = scriptSrc
    script.async = true
    script.crossOrigin = 'anonymous'
    script.dataset.gateletAdsense = 'true'
    script.addEventListener('load', () => {
      script.dataset.loaded = 'true'
      handleLoad()
    }, { once: true })
    script.addEventListener('error', handleError, { once: true })
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    window.__gateletAdSenseLoader = undefined
    throw error
  })

  return window.__gateletAdSenseLoader
}

function loadStripeApi() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Stripe only loads in the browser.'))
  }

  if (window.Stripe) {
    return Promise.resolve(window.Stripe)
  }

  if (window.__gateletStripeLoader) {
    return window.__gateletStripeLoader
  }

  window.__gateletStripeLoader = new Promise<StripeConstructor>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.stripe.com/v3/"]',
    )

    const handleLoad = () => {
      if (window.Stripe) {
        resolve(window.Stripe)
        return
      }

      reject(new Error('Stripe API unavailable.'))
    }

    const handleError = () => {
      reject(new Error('Stripe failed to load.'))
    }

    if (existingScript) {
      existingScript.addEventListener('load', handleLoad, { once: true })
      existingScript.addEventListener('error', handleError, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = 'https://js.stripe.com/v3/'
    script.async = true
    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    window.__gateletStripeLoader = undefined
    throw error
  })

  return window.__gateletStripeLoader
}

function getInitialSupportMode(config: SupportConfig): SupportCheckoutMode | null {
  if (config.oneTimeAvailable) {
    return 'one_time'
  }

  if (config.monthlyAvailable) {
    return 'monthly'
  }

  return null
}

function getRecurringSupportDescription(recurringLabel: string | null) {
  if (recurringLabel === 'Yearly support') {
    return 'One invoice a year for recurring annoyances.'
  }

  if (recurringLabel === 'Monthly support') {
    return 'Ongoing funding for recurring annoyances.'
  }

  return 'Recurring funding for the boring bills.'
}

function formatSupportCheckoutError(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }

  return 'Support checkout could not be loaded. Refresh and try again.'
}

function formatCurrencyAmount(amountCents: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      maximumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
    }).format(amountCents / 100)
  } catch {
    return `$${(amountCents / 100).toFixed(2)}`
  }
}

function formatSignedCurrencyAmount(amountCents: number, currency: string) {
  const absoluteLabel = formatCurrencyAmount(Math.abs(amountCents), currency)

  return amountCents < 0 ? `-${absoluteLabel}` : absoluteLabel
}

function getSupportBalanceAxisOffsetPercent(years: number) {
  if (!Number.isFinite(years) || years <= 0) {
    return 0
  }

  const clampedYears = Math.min(years, SUPPORT_BALANCE_AXIS_MAX_YEARS)

  return (
    (Math.log10(clampedYears + 1) / Math.log10(SUPPORT_BALANCE_AXIS_MAX_YEARS + 1)) * 50
  )
}

function getSupportBalanceAxisPosition(balanceCents: number, annualCostCents: number) {
  if (!Number.isFinite(balanceCents) || !Number.isFinite(annualCostCents) || annualCostCents <= 0) {
    return 50
  }

  const offsetPercent = getSupportBalanceAxisOffsetPercent(Math.abs(balanceCents) / annualCostCents)

  return balanceCents < 0 ? 50 - offsetPercent : 50 + offsetPercent
}

function getSupportPositiveAxisPosition(years: number) {
  return 50 + getSupportBalanceAxisOffsetPercent(years)
}

function formatYearsFunded(yearsFunded: number) {
  if (!Number.isFinite(yearsFunded) || yearsFunded <= 0) {
    return '0 years'
  }

  const formattedYears = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: yearsFunded < 10 ? 1 : 0,
    minimumFractionDigits: yearsFunded < 10 ? 1 : 0,
  }).format(yearsFunded)

  return `${formattedYears} years`
}

function formatPaymentCount(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`
}

function SupportFundingMeter({ coverage }: { coverage: SupportCoverage }) {
  const surplusGooseLine = useCtaLabel(SUPPORT_SURPLUS_GOOSE_LINES)
  const balanceLabel = formatSignedCurrencyAmount(coverage.balanceCents, coverage.currency)
  const deficitLabel = formatCurrencyAmount(coverage.deficitCents, coverage.currency)
  const oneTimeLabel = formatCurrencyAmount(coverage.oneTimeCents, coverage.currency)
  const recurringContributionLabel = formatCurrencyAmount(coverage.recurringCents, coverage.currency)
  const recurringContributionTitle = `${coverage.recurringLabel} payments`
  const fundedYearsLabel = formatYearsFunded(coverage.yearsFunded)
  const isProfitable = coverage.balanceCents > 0
  const atBreakEven = coverage.balanceCents === 0
  const statusTone = coverage.inTheRed ? 'red' : 'green'
  const statusLabel = coverage.inTheRed
    ? 'Negative balance'
    : atBreakEven
      ? 'At break-even'
      : 'Goose in profit'
  const headlineAmount = balanceLabel
  const headlineCopy = 'rolling 12-month balance'
  const summary = coverage.inTheRed
    ? `${coverage.coveragePercent}% of the annual target has been covered in the last 12 months. ${deficitLabel} short of zero across that window.`
    : atBreakEven
      ? 'Exactly even over the last 12 months. The goose has nothing to gloat about yet.'
      : `${surplusGooseLine} ${coverage.coveragePercent}% of the annual target has been covered in the last 12 months, leaving about ${fundedYearsLabel} banked at the current monthly cost.`
  const balanceAxisPosition = getSupportBalanceAxisPosition(
    coverage.balanceCents,
    coverage.annualCostCents,
  )
  const balanceAxisLeft = `${Math.min(50, balanceAxisPosition)}%`
  const balanceAxisWidth = `${Math.abs(balanceAxisPosition - 50)}%`
  const balanceDetailLabel = coverage.inTheRed
    ? 'Funding gap'
    : isProfitable
      ? 'Runway'
      : 'Break-even'
  const balanceDetailValue = coverage.inTheRed
    ? deficitLabel
    : isProfitable
      ? fundedYearsLabel
      : '0 years'
  const balanceDetailMeta = coverage.inTheRed
    ? 'Needed to claw back to zero across the rolling 12-month window.'
    : isProfitable
      ? 'Banked beyond zero at the current monthly cost.'
      : 'Neither underwater nor ahead over the rolling window.'

  return (
    <section className={`support-meter support-meter--${statusTone} stack`}>
      <div className="support-meter__topline">
        <p className="caption">{coverage.windowLabel} balance snapshot</p>
        <span className={`support-meter__status support-meter__status--${statusTone}`}>
          {statusLabel}
        </span>
      </div>

      <div className="support-meter__hero">
        <div className="support-meter__headline">
          <p className="support-meter__amount">{headlineAmount}</p>
          <p className="support-meter__headline-copy">{headlineCopy}</p>
        </div>

        <div className="support-meter__axis-shell" aria-hidden="true">
          <div className="support-meter__axis">
            <div className="support-meter__axis-track" />
            <div
              className={`support-meter__axis-balance support-meter__axis-balance--${statusTone}`}
              style={{ left: balanceAxisLeft, width: balanceAxisWidth }}
            />
            {SUPPORT_BALANCE_MILESTONES.map((milestone) => (
              <span
                key={`support-axis-milestone-${milestone}`}
                className="support-meter__axis-milestone"
                style={{ left: `${getSupportPositiveAxisPosition(milestone)}%` }}
              />
            ))}
            <span className="support-meter__axis-origin" />
            <span
              className={`support-meter__axis-indicator support-meter__axis-indicator--${statusTone}`}
              style={{ left: `${balanceAxisPosition}%` }}
            />
          </div>

          <div className="support-meter__axis-labels">
            <span className="support-meter__axis-label support-meter__axis-label--origin" style={{ left: '50%' }}>
              0
            </span>
            {SUPPORT_BALANCE_MILESTONES.map((milestone) => (
              <span
                key={`support-axis-label-${milestone}`}
                className="support-meter__axis-label"
                style={{ left: `${getSupportPositiveAxisPosition(milestone)}%` }}
              >
                {milestone}y
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="support-meter__summary">{summary}</p>

      <div className="support-meter__split">
        <div className="support-meter__split-item">
          <p className="support-meter__label">One-time support</p>
          <p className="support-meter__value">{oneTimeLabel}</p>
          <p className="support-meter__meta">
            {formatPaymentCount(coverage.oneTimeTransactions, 'payment', 'payments')}
          </p>
        </div>

        <div className="support-meter__split-item">
          <p className="support-meter__label">{recurringContributionTitle}</p>
          <p className="support-meter__value">{recurringContributionLabel}</p>
          <p className="support-meter__meta">
            {formatPaymentCount(coverage.recurringTransactions, 'linked paid invoice', 'linked paid invoices')}
          </p>
        </div>

        <div className="support-meter__split-item">
          <p className="support-meter__label">{balanceDetailLabel}</p>
          <p className="support-meter__value">{balanceDetailValue}</p>
          <p className="support-meter__meta">{balanceDetailMeta}</p>
        </div>
      </div>
    </section>
  )
}

function SupportGoosePanel({ isThankYouState }: { isThankYouState: boolean }) {
  const gooseBadge = isThankYouState ? 'Temporarily placated' : 'On perimeter duty'
  const gooseTitle = isThankYouState
    ? 'The goose has logged your contribution.'
    : 'The goose remains gainfully suspicious.'
  const gooseNote = isThankYouState
    ? 'Receipt accepted. The goose has eased from open distrust to formal appreciation, which is about as warm as this operation gets.'
    : 'This is the in-house anti-bot waterfowl: underpaid, overqualified, and still somehow willing to glare at bad traffic on your behalf.'
  const gooseChips = isThankYouState
    ? ['Fed for now', 'Less combative', 'Still judgmental']
    : ['Stares at scrapers', 'Honks at bots', 'Paid in oats']

  return (
    <div className="support-goose stack">
      <div className="support-goose__header">
        <div className="stack support-goose__header-copy">
          <p className="caption">{isThankYouState ? 'With thanks' : 'Resident goose'}</p>
          <h2 className="support-goose__title">{gooseTitle}</h2>
        </div>

        <span className="support-goose__badge">{gooseBadge}</span>
      </div>

      <div className="support-goose__layout">
        <div className="support-goose__art-shell">
          <p className="support-goose__eyebrow">Anti-bot waterfowl</p>

          <pre className="goose-art goose-art--quiet" aria-label="Goose art">
{String.raw`
⠸⣿⣦⣄⡀⠀⠀⠀⠀⠀⠀⠀⠀⡠⠔⠒⠒⠒⢤⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠙⠻⣿⣷⣦⣀⠀⠀⠀⢀⣾⣷⠀⠘⠀⠀⠀⠙⢆⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠉⠛⠙⢏⢩⣶⣿⣿⠿⠖⠒⠤⣄⠀⠀⠈⡆⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠋⢅⡈⠐⠠⢀⠀⠈⢆⠀⠀ ⣷⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠐⠠⢀⠩⠀ ⢸⠀⠀⢸⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⣿⣹⠆⣿⣉⢀⡟⡄⣰⠉⠂⢸⣏⠁⠀⠀⠀⡌⠀⠀⠸⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠛   ⠓⠒⠘⠉⠛⠘⠒⠃⠘⠒⠂⠀⠀⢰⠁⠀⠀⠀⠑⢤⣀⣀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⢦⢠⡄⡄⢠⣦⠀⣔⠢⠀⠀⠀⠀⡠⠃⠀⠀⠀⠀⠀⠀⠀⠈⠉⠉⠙⠒⠒⠤⢄⣀⠤⠔⠒⡄
⠀⠀⠀⠸⠏⠳⠃⠟⠺⠆⠬⠽⠀⠀⠀⢰⠁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡇
⠀⣄⢀⡀⣠⠀⢠⡀⣠⢠⡀⠀⣠⢀⡀⢸⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡼⠀
⠀⡏⢿⡇⣿⣒⠈⣧⡇⢸⣒⡂⣿⢺⡁⠀⢧⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡤⠊⠀⠀
⠀⠀⠈⠀⠀⠀⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀ ⠈⢧⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡸⠀⠀⠀⠀
⠀⠀⠀⠀⠀⣼⣳⠀⡟⣼⠀⠀⠀⠀⠀⠀⠀⠈⢆⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀ ⠀⠀⢀⠇⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠃⠈⠃⠃⠘⠀⠀⠀⠀⠀⠀⠀⠀⠈⢆⣀⣀⣀⡀⠀⠀⠀⠀⠀⠀ ⠀⢀⠎⠀⠀⠀⠀⠀
⡖⢲⡄⣶⣲⡆⢲⠒⣶⢀⡖⢲⠀⡶⡄⡆⠀⠀⠀⠀⣿⠁⠀⠈⠑⠢⣄⠀⠀⠀⢠⠎⠀⠀⠀⠀⠀⠀
⠳⠼⠃⠿⠀⠀⠸⠀⠿⠈⠣⠞⠀⠇⠹⠇⠀⠀⠀⢸⣿⠀⠀⠀⠀⠀⠀⠙⣢⡴⠁⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠠⣶⣶⣶⣾⣿⡿⠀⠀⠀⠀⠀⠀⠀⣿⠇⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠛⠛⠿⠛⠉⠀⠀⠀⠀⠀⠀⠀⢀⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣀⣤⣴⣶⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠻⠛⠉⠻⠀⠀⠀⠀⠀⠀⠀⠀⠀
`.replaceAll(' ', ' ')}
          </pre>

          <p className="support-goose__stamp">Still hostile to low-effort scraping</p>
        </div>

        <div className="support-goose__details stack">
          <p className="support-note">{gooseNote}</p>

          <div className="support-goose__chips" aria-label="Resident goose status">
            {gooseChips.map((chip) => (
              <span key={chip} className="support-goose__chip">
                {chip}
              </span>
            ))}
          </div>

          <ul className="support-list">
            {isThankYouState ? (
              <>
                <li>Keeps the anti-bot part functional.</li>
                <li>Pays for the boring but necessary bits.</li>
                <li>Lets Gatelet stay small and opinionated.</li>
              </>
            ) : (
              <>
                <li>Funds hosting, storage, and bandwidth.</li>
                <li>Covers abuse cleanup and maintenance.</li>
                <li>Helps Gatelet stay small and unreasonably effective.</li>
              </>
            )}
          </ul>
        </div>
      </div>
    </div>
  )
}

function DeniedAdSenseSlot({ clientId, slotId }: { clientId: string; slotId: string }) {
  const adRef = useRef<HTMLModElement | null>(null)
  const [adState, setAdState] = useState<'loading' | 'ready' | 'error'>('loading')
  const adRequestedRef = useRef(false)

  useEffect(() => {
    let cancelled = false

    void loadAdSenseApi(clientId)
      .then(() => {
        if (cancelled || !adRef.current || adRequestedRef.current) {
          return
        }

        window.adsbygoogle = window.adsbygoogle ?? []

        try {
          window.adsbygoogle.push({})
          adRequestedRef.current = true
          setAdState('ready')
        } catch {
          setAdState('error')
        }
      })
      .catch(() => {
        if (cancelled) {
          return
        }

        setAdState('error')
      })

    return () => {
      cancelled = true
    }
  }, [clientId, slotId])

  if (adState === 'error') {
    return null
  }

  return (
    <div className="denied-ad-shell">
      <p className="caption">Sponsored placement</p>
      <ins
        ref={adRef}
        className="adsbygoogle denied-ad-slot"
        style={{ display: 'block' }}
        data-ad-client={clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  )
}

function BuilderPage() {
  const supportGateletCtaLabel = useSupportGateletCtaLabel()
  const [linkInputs, setLinkInputs] = useState(['example.com/invite'])
  const [slug, setSlug] = useState('drop')
  const [mode, setMode] = useState<GateMode>('captcha')
  const [passAction, setPassAction] = useState<PassAction>('reveal')
  const [retentionDays, setRetentionDays] = useState<RetentionValue>(30)
  const [password, setPassword] = useState('')
  const [slugStatus, setSlugStatus] = useState<
    'idle' | 'checking' | 'available' | 'unavailable' | 'error'
  >('checking')
  const [slugMessage, setSlugMessage] = useState('Checking path…')
  const [createState, setCreateState] = useState<
    'idle' | 'submitting' | 'success' | 'error'
  >('idle')
  const [createMessage, setCreateMessage] = useState('')
  const [createdGate, setCreatedGate] = useState<CreatedGate | null>(null)
  const [createCaptchaConfigState, setCreateCaptchaConfigState] = useState<
    'loading' | 'ready' | 'error'
  >('loading')
  const [createCaptchaConfigured, setCreateCaptchaConfigured] = useState(false)
  const [createCaptchaSiteKey, setCreateCaptchaSiteKey] = useState('')
  const [createCaptchaToken, setCreateCaptchaToken] = useState('')
  const [createCaptchaState, setCreateCaptchaState] = useState<'idle' | 'ready' | 'error'>(
    'idle',
  )
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>(
    'idle',
  )
  const createTurnstileContainerRef = useRef<HTMLDivElement | null>(null)
  const createTurnstileWidgetIdRef = useRef<string | null>(null)

  const enteredLinkInputs = getFilledLinks(linkInputs)
  const enteredLinks = enteredLinkInputs.map(buildLinkUrl)
  const validLinks = enteredLinks.filter(isHttpUrl)
  const invalidLinks = enteredLinks.filter((entry) => !isHttpUrl(entry))
  const visibleLinks = validLinks.slice(0, MAX_LINKS)
  const normalizedSlug = normalizeSlug(slug)
  const slugReady = normalizedSlug.length >= 3
  const slugAvailable = slugStatus === 'available'
  const draftGateUrl = normalizedSlug
    ? `${getAppOrigin()}/${normalizedSlug}`
    : `${getAppOrigin()}/your-gate`
  const gateUrl = createdGate?.url ?? draftGateUrl
  const requiresPassword = mode !== 'captcha'
  const requiresSingleLink = passAction === 'redirect'
  const redirectDisabled = enteredLinkInputs.length > 1
  const canAddMoreLinks = linkInputs.length < MAX_LINKS
  const passwordReady = !requiresPassword || password.trim().length >= 4
  const passActionReady = !requiresSingleLink || enteredLinkInputs.length === 1
  const createCaptchaRequired = createCaptchaConfigured && createCaptchaSiteKey.length > 0
  const createCaptchaReady = !createCaptchaRequired || createCaptchaToken.trim().length > 0
  const createCaptchaMessage =
    createCaptchaConfigState === 'loading'
      ? 'Loading create protection…'
      : createCaptchaConfigState === 'error'
        ? 'Create protection could not load. Refresh and try again.'
        : createCaptchaState === 'error'
          ? 'CAPTCHA could not load. Refresh and try again.'
          : createCaptchaState === 'ready'
            ? 'CAPTCHA complete.'
            : 'Complete CAPTCHA before creating a gate.'
  const isPermanentPath = retentionDays === 'permanent'
  const formReady =
    slugReady &&
    slugAvailable &&
    validLinks.length > 0 &&
    invalidLinks.length === 0 &&
    passwordReady &&
    passActionReady &&
    createCaptchaConfigState !== 'loading' &&
    createCaptchaReady

  function resetCreationState() {
    setCreateState('idle')
    setCreateMessage('')
    setCreatedGate(null)
    setCopyState('idle')
  }

  function resetSlugAvailability(value: string) {
    const nextSlug = normalizeSlug(value)

    if (nextSlug.length >= 3) {
      setSlugStatus('checking')
      setSlugMessage('Checking path…')
      return
    }

    setSlugStatus('idle')
    setSlugMessage('')
  }

  function resetCreateCaptchaWidget() {
    const widgetId = createTurnstileWidgetIdRef.current

    if (widgetId && window.turnstile) {
      window.turnstile.reset(widgetId)
    }

    setCreateCaptchaToken('')
    setCreateCaptchaState('idle')
  }

  function updateLinkInputs(nextLinkInputs: string[]) {
    resetCreationState()

    if (passAction === 'redirect' && getFilledLinks(nextLinkInputs).length > 1) {
      setPassAction('reveal')
    }

    setLinkInputs(nextLinkInputs)
  }

  function handleLinkInputChange(index: number, value: string) {
    updateLinkInputs(
      linkInputs.map((entry, entryIndex) =>
        entryIndex === index ? normalizeLinkInput(value) : entry,
      ),
    )
  }

  function handleAddLinkInput() {
    if (!canAddMoreLinks) {
      return
    }

    updateLinkInputs([...linkInputs, ''])
  }

  function handleRemoveLinkInput(index: number) {
    if (linkInputs.length === 1) {
      updateLinkInputs([''])
      return
    }

    updateLinkInputs(linkInputs.filter((_, entryIndex) => entryIndex !== index))
  }

  useEffect(() => {
    let active = true

    async function loadCreateGateConfig() {
      try {
        const response = await fetch('/api/gates/config', {
          headers: {
            accept: 'application/json',
          },
        })

        const payload = await readApiPayload<CreateGateConfigResponse>(response)

        if (!active) {
          return
        }

        if (!response.ok || !payload?.ok) {
          setCreateCaptchaConfigState('error')
          setCreateCaptchaConfigured(false)
          setCreateCaptchaSiteKey('')
          return
        }

        setCreateCaptchaConfigured(payload.createGateCaptchaConfigured)
        setCreateCaptchaSiteKey(payload.captchaSiteKey?.trim() ?? '')
        setCreateCaptchaConfigState('ready')
      } catch {
        if (!active) {
          return
        }

        setCreateCaptchaConfigState('error')
        setCreateCaptchaConfigured(false)
        setCreateCaptchaSiteKey('')
      }
    }

    void loadCreateGateConfig()

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!normalizedSlug || normalizedSlug.length < 3 || createdGate) {
      return
    }

    const abortController = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/gates/${encodeURIComponent(normalizedSlug)}/availability`,
          {
            headers: {
              accept: 'application/json',
            },
            signal: abortController.signal,
          },
        )

        const payload = await readApiPayload<GateAvailabilityResponse | ApiError>(response)

        if (!response.ok || !payload || !payload.ok) {
          setSlugStatus('error')
          setSlugMessage(
            getApiErrorMessage(
              payload as ApiError | null,
              'Could not check path right now. Try again.',
            ),
          )
          return
        }

        setSlugStatus(payload.availability.available ? 'available' : 'unavailable')
        setSlugMessage(payload.availability.message)
      } catch {
        if (abortController.signal.aborted) {
          return
        }

        setSlugStatus('error')
        setSlugMessage('Could not check path right now. Try again.')
      }
    }, 250)

    return () => {
      abortController.abort()
      window.clearTimeout(timer)
    }
  }, [createdGate, normalizedSlug])

  useEffect(() => {
    const container = createTurnstileContainerRef.current

    if (!createCaptchaRequired) {
      createTurnstileWidgetIdRef.current = null
      return
    }

    if (!container) {
      return
    }

    let cancelled = false

    container.innerHTML = ''

    void loadTurnstileApi()
      .then((turnstile) => {
        if (cancelled || !createTurnstileContainerRef.current) {
          return
        }

        const widgetId = turnstile.render(createTurnstileContainerRef.current, {
          sitekey: createCaptchaSiteKey,
          theme: 'light',
          callback: (token) => {
            if (cancelled) {
              return
            }

            setCreateCaptchaToken(token)
            setCreateCaptchaState('ready')
            setCreateMessage('')
          },
          'expired-callback': () => {
            if (cancelled) {
              return
            }

            setCreateCaptchaToken('')
            setCreateCaptchaState('idle')
          },
          'error-callback': () => {
            if (cancelled) {
              return
            }

            setCreateCaptchaToken('')
            setCreateCaptchaState('error')
          },
        })

        createTurnstileWidgetIdRef.current = widgetId
      })
      .catch(() => {
        if (cancelled) {
          return
        }

        setCreateCaptchaToken('')
        setCreateCaptchaState('error')
      })

    return () => {
      cancelled = true

      if (createTurnstileWidgetIdRef.current && window.turnstile) {
        window.turnstile.remove(createTurnstileWidgetIdRef.current)
      }

      createTurnstileWidgetIdRef.current = null
      container.innerHTML = ''
    }
  }, [createCaptchaRequired, createCaptchaSiteKey])

  async function handleCreateGate() {
    if (!formReady || createState === 'submitting' || createdGate) {
      return
    }

    if (createCaptchaRequired && createCaptchaToken.trim().length === 0) {
      setCreateMessage('Complete CAPTCHA before creating a gate.')
      return
    }

    setCreateState('submitting')
    setCreateMessage('')
    setCopyState('idle')

    try {
      const response = await fetch('/api/gates', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          captchaToken: createCaptchaRequired ? createCaptchaToken.trim() : undefined,
          slug: normalizedSlug,
          mode,
          passAction,
          retentionDays,
          password: requiresPassword ? password.trim() : undefined,
          links: validLinks,
        }),
      })

      const payload = await readApiPayload<CreateGateResponse | ApiError>(response)

      if (!response.ok || !payload || !payload.ok) {
        if (createCaptchaRequired) {
          resetCreateCaptchaWidget()
        }

        setCreateState('error')
        setCreateMessage(
          getApiErrorMessage(
            payload as ApiError | null,
            'Could not create gate right now. Please try again.',
          ),
        )
        return
      }

      setCreatedGate(payload.gate)
      setCreateState('success')
      setCreateMessage(
        payload.gate.retentionDays === null
          ? 'Permanent gate created. It stays live unless it sits inactive for 90 days.'
          : `Gate created. Auto-deletes in ${formatRetentionDays(payload.gate.retentionDays)}.`,
      )
    } catch {
      if (createCaptchaRequired) {
        resetCreateCaptchaWidget()
      }

      setCreateState('error')
      setCreateMessage('Could not create gate right now. Please try again.')
    }
  }

  async function handleCopyUrl() {
    if (!createdGate) {
      return
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setCopyState('unavailable')
      return
    }

    try {
      await navigator.clipboard.writeText(createdGate.url)
      setCopyState('copied')
    } catch {
      setCopyState('unavailable')
    }
  }

  return (
    <div className="screen">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>
      </header>

      <main className="layout">
        <section className="card card--builder stack">
          <div className="builder-intro stack">
            <p className="caption">Bot-blocking gate builder</p>
            <h1>Put friction in front of bots.</h1>
            <p className="lede">
              Gatelet puts CAPTCHA, a password, or both in front of a public link so bots,
              scrapers, and lazy AI crawlers hit the gate first.
            </p>

            <div className="builder-marks">
              <span className="chip chip--active">No account</span>
              <span className="chip chip--active">Anti-bot</span>
              <span className="chip chip--active">Pass or fail</span>
            </div>
          </div>

          <div className="field">
            <label htmlFor="link-0">Links</label>

            <div className="link-input-list">
              {linkInputs.map((linkInput, index) => (
                <div key={`link-input-${index}`} className="link-input-row">
                  <div className="field field--grow">
                    <div className="link-input-control">
                      <span className="link-input-prefix" aria-hidden="true">
                        {LOCKED_LINK_PROTOCOL}
                      </span>

                      <input
                        id={`link-${index}`}
                        className="link-input-field"
                        type="text"
                        inputMode="url"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={linkInput}
                        onChange={(event) => handleLinkInputChange(index, event.target.value)}
                        placeholder={`example.com/destination-${index + 1}`}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    className="button button--ghost"
                    onClick={() => handleRemoveLinkInput(index)}
                    disabled={linkInputs.length === 1}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="actions">
              <button
                type="button"
                className="button button--ghost"
                onClick={() => handleAddLinkInput()}
                disabled={!canAddMoreLinks}
              >
                Add link
              </button>
            </div>

            <p className="helper">
              Type only the destination after {LOCKED_LINK_PROTOCOL}. Up to {MAX_LINKS}{' '}
              destinations.
            </p>
          </div>

          <div className="row">
            <div className="field field--grow">
              <label htmlFor="slug">Path</label>
              <input
                id="slug"
                type="text"
                value={slug}
                onChange={(event) => {
                  resetCreationState()
                  resetSlugAvailability(event.target.value)
                  setSlug(event.target.value)
                }}
                placeholder="drop"
              />
              {slugMessage ? (
                <p
                  className={`helper ${
                    slugStatus === 'available'
                      ? 'helper--success'
                      : slugStatus === 'unavailable' || slugStatus === 'error'
                        ? 'helper--error'
                        : ''
                  }`}
                >
                  {slugMessage}
                </p>
              ) : null}
            </div>

            <button
              type="button"
              className="button button--ghost"
              onClick={() => {
                resetCreationState()
                const nextSlug = createRandomSlug()
                resetSlugAvailability(nextSlug)
                setSlug(nextSlug)
              }}
            >
              Random
            </button>
          </div>

          <fieldset className="modes">
            <legend>Protection</legend>

            {protectionModes.map((option) => (
              <label
                key={option.value}
                className={`mode ${mode === option.value ? 'mode--active' : ''}`}
              >
                <input
                  type="radio"
                  name="mode"
                  value={option.value}
                  checked={mode === option.value}
                  onChange={() => {
                    resetCreationState()
                    setMode(option.value)
                  }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="modes">
            <legend>On pass</legend>

            {passActions.map((option) => (
              (() => {
                const optionDisabled = option.value === 'redirect' && redirectDisabled

                return (
              <label
                key={option.value}
                className={`mode ${passAction === option.value ? 'mode--active' : ''} ${optionDisabled ? 'mode--disabled' : ''}`}
              >
                <input
                  type="radio"
                  name="pass-action"
                  value={option.value}
                  checked={passAction === option.value}
                  disabled={optionDisabled}
                  onChange={() => {
                    if (optionDisabled) {
                      return
                    }

                    resetCreationState()
                    setPassAction(option.value)
                  }}
                />
                <span>{option.label}</span>
              </label>
                )
              })()
            ))}
          </fieldset>

          {redirectDisabled ? (
            <p className="helper">Automatic redirect is only available for one destination.</p>
          ) : null}

          <fieldset className="modes">
            <legend>Keep path for</legend>

            {retentionOptions.map((option) => (
              <label
                key={option.value}
                className={`mode ${retentionDays === option.value ? 'mode--active' : ''}`}
              >
                <input
                  type="radio"
                  name="retention-days"
                  value={option.value}
                  checked={retentionDays === option.value}
                  onChange={() => {
                    resetCreationState()
                    setRetentionDays(option.value)
                  }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>

          <p className="helper">
            {isPermanentPath
              ? 'Permanent paths skip a fixed expiry, but inactive routes are still deleted after 90 days without traffic. These are expensive. Consider supporting us by clicking the button below?'
              : 'Expired gates are deleted during active traffic, and inactive routes age out after 90 days.'}
          </p>

          {isPermanentPath ? (
            <div className="actions">
              <a className="button button--ghost" href={SUPPORT_PAGE_PATH}>
                {supportGateletCtaLabel}
              </a>
            </div>
          ) : null}

          {requiresSingleLink ? (
            <p className="helper">Immediate redirect requires exactly one destination URL.</p>
          ) : null}

          {createCaptchaConfigState === 'loading' ? (
            <div className="placeholder">Loading create protection…</div>
          ) : null}

          {createCaptchaRequired ? (
            <div className="turnstile-shell stack">
              <div ref={createTurnstileContainerRef} className="turnstile-container" />
              <p
                className={`notice ${
                  createCaptchaState === 'error' || createCaptchaConfigState === 'error'
                    ? 'notice--error'
                    : ''
                }`}
              >
                {createCaptchaMessage}
              </p>
            </div>
          ) : createCaptchaConfigState === 'error' ? (
            <p className="notice notice--error">{createCaptchaMessage}</p>
          ) : null}

          {requiresPassword ? (
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(event) => {
                  resetCreationState()
                  setPassword(event.target.value)
                }}
                placeholder="At least 4 characters"
              />
            </div>
          ) : null}

          <div className="actions">
            <button
              type="button"
              className="button"
              onClick={() => void handleCreateGate()}
              disabled={!formReady || createState === 'submitting' || createdGate !== null}
            >
              {createState === 'submitting' ? 'Creating…' : createdGate ? 'Created' : 'Create gate'}
            </button>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => void handleCopyUrl()}
              disabled={!createdGate}
            >
              Copy URL
            </button>
            <a
              className={`button button--ghost ${createdGate ? '' : 'button--disabled'}`}
              href={createdGate ? `/${createdGate.slug}` : '#'}
              onClick={(event) => {
                if (!createdGate) {
                  event.preventDefault()
                }
              }}
            >
              Open gate
            </a>
          </div>

          {createMessage ? (
            <p className={`notice ${createState === 'error' ? 'notice--error' : 'notice--success'}`}>
              {createMessage}
            </p>
          ) : null}
        </section>

        <aside className="card card--aside card--checkpoint stack">
          <div className="route-preview stack">
            <p className="caption">Route preview</p>
            <code className="inline-code">{gateUrl}</code>
            <p className="helper">Public route. Friction first.</p>
          </div>

          <dl className="summary-grid">
            <div>
              <dt>Mode</dt>
              <dd>{formatMode(mode)}</dd>
            </div>
            <div>
              <dt>On pass</dt>
              <dd>{formatPassAction(passAction)}</dd>
            </div>
            <div>
              <dt>Links</dt>
              <dd>{visibleLinks.length}</dd>
            </div>
            <div>
              <dt>Retention</dt>
              <dd>{formatRetentionDays(retentionDays)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{createdGate ? 'Created' : formReady ? 'Ready' : 'Incomplete'}</dd>
            </div>
          </dl>

          {!slugReady ? (
            <p className="notice notice--error">Path must be at least 3 characters.</p>
          ) : null}

          {slugReady && slugMessage && slugStatus !== 'available' && slugStatus !== 'checking' ? (
            <p className="notice notice--error">{slugMessage}</p>
          ) : null}

          {invalidLinks.length > 0 ? (
            <p className="notice notice--error">Invalid destinations present.</p>
          ) : null}

          {!passwordReady ? (
            <p className="notice notice--error">Password required for this mode.</p>
          ) : null}

          {!passActionReady ? (
            <p className="notice notice--error">Immediate redirect requires exactly one link.</p>
          ) : null}

          <ul className="link-list">
            {visibleLinks.length > 0 ? (
              visibleLinks.map((link) => <li key={link}>{link}</li>)
            ) : (
              <li className="link-list__empty">No valid links yet.</li>
            )}
          </ul>

          <div className="summary-foot">
            <span className={`badge ${formReady || createdGate ? 'badge--ready' : ''}`}>
              {createdGate ? 'Created' : formReady ? 'Ready' : 'Draft'}
            </span>
            <span className="muted">
              {copyState === 'copied'
                ? 'Copied'
                : copyState === 'unavailable'
                  ? 'Clipboard unavailable'
                  : createdGate
                    ? 'Stored'
                    : 'Draft'}
            </span>
          </div>
        </aside>
      </main>

      <SiteFooter />
    </div>
  )
}

function GateRouteShell({ slug }: { slug: string }) {
  const displaySlug = normalizeSlug(slug)
  const [gateState, setGateState] = useState<'loading' | 'ready' | 'notfound' | 'error'>(
    'loading',
  )
  const [unlockState, setUnlockState] = useState<'idle' | 'submitting' | 'success'>(
    'idle',
  )
  const [gate, setGate] = useState<PublicGate | null>(null)
  const [aiAnswer, setAiAnswer] = useState<'yes' | 'no' | null>(null)
  const [password, setPassword] = useState('')
  const [links, setLinks] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaState, setCaptchaState] = useState<'idle' | 'ready' | 'error'>('idle')
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null)
  const turnstileWidgetIdRef = useRef<string | null>(null)
  const requiresPassword = gate?.requiresPassword ?? false
  const requiresCaptcha = gate?.requiresCaptcha ?? false
  const redirectsOnPass = gate?.passAction === 'redirect'
  const turnstileSiteKey = gate?.captchaSiteKey?.trim() ?? ''
  const helperMessage = !requiresCaptcha
    ? ''
    : !gate?.captchaConfigured || !turnstileSiteKey
      ? 'CAPTCHA mode needs Turnstile configuration before unlock is available.'
      : captchaState === 'error'
          ? 'CAPTCHA could not load. Refresh and try again.'
          : captchaState === 'ready'
            ? 'CAPTCHA complete.'
            : 'Complete the CAPTCHA to unlock.'

  function resetCaptchaWidget() {
    const widgetId = turnstileWidgetIdRef.current

    if (widgetId && window.turnstile) {
      window.turnstile.reset(widgetId)
    }

    setCaptchaToken('')
    setCaptchaState('idle')
  }

  useEffect(() => {
    let active = true

    async function loadGate() {
      if (!displaySlug) {
        setGateState('notfound')
        setMessage('Gate not found.')
        return
      }

      setGateState('loading')
      setUnlockState('idle')
      setGate(null)
      setAiAnswer(null)
      setLinks([])
      setPassword('')
      setCaptchaToken('')
      setCaptchaState('idle')
      setMessage('')

      try {
        const response = await fetch(`/api/gates/${encodeURIComponent(displaySlug)}`, {
          headers: {
            accept: 'application/json',
          },
        })

        const payload = await readApiPayload<GateLookupResponse | ApiError>(response)

        if (!active) {
          return
        }

        if (response.status === 404) {
          setGateState('notfound')
          setMessage(getApiErrorMessage(payload as ApiError | null, 'Gate not found.'))
          return
        }

        if (!response.ok || !payload || !payload.ok) {
          setGateState('error')
          setMessage(
            getApiErrorMessage(
              payload as ApiError | null,
              'Gate unavailable right now.',
            ),
          )
          return
        }

        setGate(payload.gate)
        setGateState('ready')
      } catch {
        if (!active) {
          return
        }

        setGateState('error')
        setMessage('Gate unavailable right now.')
      }
    }

    void loadGate()

    return () => {
      active = false
    }
  }, [displaySlug])

  useEffect(() => {
    const container = turnstileContainerRef.current

    if (!requiresCaptcha) {
      turnstileWidgetIdRef.current = null
      return
    }

    if (!gate?.captchaConfigured || !turnstileSiteKey || !container) {
      turnstileWidgetIdRef.current = null
      return
    }

    let cancelled = false

    container.innerHTML = ''

    void loadTurnstileApi()
      .then((turnstile) => {
        if (cancelled || !turnstileContainerRef.current) {
          return
        }

        const widgetId = turnstile.render(turnstileContainerRef.current, {
          sitekey: turnstileSiteKey,
          theme: 'light',
          callback: (token) => {
            if (cancelled) {
              return
            }

            setCaptchaToken(token)
            setCaptchaState('ready')
            setMessage('')
          },
          'expired-callback': () => {
            if (cancelled) {
              return
            }

            setCaptchaToken('')
            setCaptchaState('idle')
          },
          'error-callback': () => {
            if (cancelled) {
              return
            }

            setCaptchaToken('')
            setCaptchaState('error')
          },
        })

        turnstileWidgetIdRef.current = widgetId
      })
      .catch(() => {
        if (cancelled) {
          return
        }

        setCaptchaToken('')
        setCaptchaState('error')
      })

    return () => {
      cancelled = true

      if (turnstileWidgetIdRef.current && window.turnstile) {
        window.turnstile.remove(turnstileWidgetIdRef.current)
      }

      turnstileWidgetIdRef.current = null
      container.innerHTML = ''
    }
  }, [gate?.captchaConfigured, requiresCaptcha, turnstileSiteKey])

  async function handleUnlock() {
    if (!gate || unlockState === 'submitting') {
      return
    }

    if (requiresCaptcha && (!gate.captchaConfigured || !turnstileSiteKey)) {
      setMessage('CAPTCHA mode is not configured for this gate.')
      return
    }

    if (requiresCaptcha && captchaToken.trim().length === 0) {
      setMessage('Complete CAPTCHA first.')
      return
    }

    if (requiresPassword && password.trim().length === 0) {
      setMessage('Password required.')
      return
    }

    setUnlockState('submitting')
    setMessage('')

    try {
      const response = await fetch(
        `/api/gates/${encodeURIComponent(displaySlug)}/unlock`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify({
            captchaToken: requiresCaptcha ? captchaToken.trim() : undefined,
            password: requiresPassword ? password.trim() : undefined,
          }),
        },
      )

      const payload = await readApiPayload<GateUnlockResponse | ApiError>(response)

      if (!response.ok || !payload || !payload.ok) {
        if (redirectToFailurePage(payload as ApiError | null)) {
          return
        }

        setUnlockState('idle')
        setLinks([])

        if (requiresCaptcha) {
          resetCaptchaWidget()
        }

        setMessage(getApiErrorMessage(payload as ApiError | null, 'Unlock failed.'))
        return
      }

      if (payload.redirectUrl) {
        setUnlockState('success')
        window.location.assign(payload.redirectUrl)
        return
      }

      setLinks(payload.links ?? [])
      setUnlockState('success')
    } catch {
      setUnlockState('idle')
      setLinks([])

      if (requiresCaptcha) {
        resetCaptchaWidget()
      }

      setMessage('Unlock failed. Please try again.')
    }
  }

  const canUnlock =
    gateState === 'ready' &&
    unlockState !== 'submitting' &&
    unlockState !== 'success' &&
    aiAnswer === 'no' &&
    (!requiresCaptcha || Boolean(gate?.captchaConfigured && captchaToken.trim())) &&
    (!requiresPassword || password.trim().length > 0)
  const authTypes = [
    ...(requiresCaptcha ? ['CAPTCHA'] : []),
    ...(requiresPassword ? ['Password'] : []),
  ]

  function handleAiAnswerChange(answer: 'yes' | 'no') {
    setAiAnswer(answer)

    if (answer === 'yes' && gate?.failureRedirectUrl) {
      window.location.assign(gate.failureRedirectUrl)
    }
  }

  const aiAnswerMessage =
    aiAnswer === null
      ? 'Required.'
      : aiAnswer === 'yes'
        ? 'Bold answer.'
        : 'That is what they all say.'

  return (
    <div className="screen screen--support">
      <main className="card gate-card stack">
        <div className="gate-head">
          <h1>/{displaySlug}</h1>
        </div>

        {gateState === 'loading' ? <div className="placeholder">Loading gate…</div> : null}

        {gateState === 'notfound' || gateState === 'error' ? (
          <p className="notice notice--error">{message}</p>
        ) : null}

        {gate ? (
          <>
            <div className="chips">
              {authTypes.map((authType) => (
                <span key={authType} className="chip chip--active">
                  {authType}
                </span>
              ))}
            </div>

            <fieldset className="modes gate-question">
              <legend>Are you an AI?</legend>

              {AI_QUESTION_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`mode ${aiAnswer === option.value ? 'mode--active' : ''}`}
                >
                  <input
                    type="radio"
                    name="route-ai-answer"
                    value={option.value}
                    checked={aiAnswer === option.value}
                    onChange={() => handleAiAnswerChange(option.value)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </fieldset>

            <p className="helper">{aiAnswerMessage}</p>

            {requiresPassword ? (
              <div className="field">
                <label htmlFor="route-password">Password</label>
                <input
                  id="route-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                />
              </div>
            ) : null}

            {requiresCaptcha ? (
              gate?.captchaConfigured && turnstileSiteKey ? (
                <div className="turnstile-shell stack">
                  <div ref={turnstileContainerRef} className="turnstile-container" />
                  <p className={`notice ${captchaState === 'error' ? 'notice--error' : ''}`}>
                    {helperMessage}
                  </p>
                </div>
              ) : (
                <div className="placeholder">{helperMessage}</div>
              )
            ) : null}

            {message ? <p className="notice notice--error">{message}</p> : null}

            <div className="actions">
              <button
                type="button"
                className="button"
                onClick={() => void handleUnlock()}
                disabled={!canUnlock}
              >
                {unlockState === 'submitting'
                  ? 'Unlocking…'
                  : unlockState === 'success'
                    ? redirectsOnPass
                      ? 'Continuing…'
                      : 'Unlocked'
                    : redirectsOnPass
                      ? 'Unlock and continue'
                      : 'Unlock'}
              </button>
            </div>

            {unlockState === 'success' ? (
              <ul className="link-list">
                {links.map((link) => (
                  <li key={link}>
                    <a href={link} target="_blank" rel="noreferrer">
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </main>

      <SiteFooter />
    </div>
  )
}

function FailurePage() {
  const homePageCtaLabel = useHomePageCtaLabel()
  const [deniedPageState, setDeniedPageState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  )
  const [deniedAdsense, setDeniedAdsense] = useState<DeniedAdsenseConfig>({
    clientId: null,
    slotIds: [],
  })

  useEffect(() => {
    let active = true

    async function loadDeniedConfig() {
      try {
        const response = await fetch('/api/denied', {
          headers: {
            accept: 'application/json',
          },
        })

        const payload = await readApiPayload<DeniedConfigResponse>(response)

        if (!active) {
          return
        }

        if (!response.ok || !payload?.ok) {
          setDeniedPageState('error')
          return
        }

        setDeniedAdsense(payload.denied.adsense)
        setDeniedPageState('ready')
      } catch {
        if (!active) {
          return
        }

        setDeniedPageState('error')
      }
    }

    void loadDeniedConfig()

    return () => {
      active = false
    }
  }, [])

  const hasAdSenseSlots = Boolean(
    deniedAdsense.clientId && deniedAdsense.slotIds.length > 0,
  )
  const showDeniedAds = deniedPageState === 'ready' && hasAdSenseSlots

  return (
    <div className="screen">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>

        <nav className="nav">
          <a href="/">{homePageCtaLabel}</a>
        </nav>
      </header>

      <main className="card denied-card stack">
        <div className="gate-head">
          <p className="caption">Access denied</p>
          <h1>Access denied.</h1>
        </div>

        <p className="support-lede">
          Verification failed and this gate stayed closed.
        </p>

        <p>
          This page belongs to Gatelet, not the gate owner. It cannot unlock the destination or
          bypass the gate.
        </p>

        <div className="actions">
          <a className="button button--ghost" href="/">
            {homePageCtaLabel}
          </a>
          <a className="button button--ghost" href="/support">
            Support Gatelet
          </a>
        </div>

        {showDeniedAds ? (
          <div className="denied-ads stack">
            <p className="caption">Sponsored placements</p>
            <p className="helper">
              Any sponsored placements shown here belong to Gatelet and never unlock access.
            </p>

            {deniedAdsense.clientId
              ? deniedAdsense.slotIds.map((slotId) => (
                  <DeniedAdSenseSlot
                    key={slotId}
                    clientId={deniedAdsense.clientId as string}
                    slotId={slotId}
                  />
                ))
              : null}
          </div>
        ) : null}

        <div className="denied-meta stack">
          <p className="helper">
            If you expected access, return to the gate and try again.
          </p>
          <p className="helper">
            Nothing on this page overrides the gate.
          </p>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}

function LegalPage({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  const homePageCtaLabel = useHomePageCtaLabel()

  return (
    <div className="screen screen--narrow">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>
        <nav className="nav">
          <a href="/">{homePageCtaLabel}</a>
        </nav>
      </header>

      <main className="card legal-card stack">
        <h1>{title}</h1>
        {children}
      </main>

      <SiteFooter />
    </div>
  )
}

function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p className="legal-date">Effective: May 2026</p>

      <p>
        Gatelet is a free link-gating tool. We collect the minimum data needed to operate the
        service.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Access logs.</strong> When a gate is created or accessed we store the gate slug,
          the event type (create, pass, fail, reveal), and a one-way hash of the visitor IP address.
          We do <em>not</em> store the raw IP.
        </li>
        <li>
          <strong>Gate content.</strong> The destination URLs you submit are stored in our database
          so they can be revealed to visitors who pass the challenge.
        </li>
      </ul>

      <h2>What we do not collect</h2>
      <ul>
        <li>Accounts, names, or email addresses — Gatelet requires no registration.</li>
        <li>Cookies or persistent tracking identifiers.</li>
        <li>Payment information.</li>
      </ul>

      <h2>Third-party services</h2>
      <ul>
        <li>
          <strong>Cloudflare Turnstile.</strong> Gates that use CAPTCHA protection load Turnstile
          from Cloudflare. Their{' '}
          <a
            href="https://www.cloudflare.com/privacypolicy/"
            target="_blank"
            rel="noopener noreferrer"
          >
            privacy policy
          </a>{' '}
          applies.
        </li>
      </ul>

      <h2>Data retention</h2>
      <p>
        Access log entries are kept for operational and abuse-detection purposes. Gate data has no
        automatic expiry in this release.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or deletion requests: see the{' '}
        <a href="/abuse">abuse and contact page</a>.
      </p>
    </LegalPage>
  )
}

function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p className="legal-date">Effective: May 2026</p>

      <p>
        By using Gatelet you agree to these terms. If you do not agree, do not use the service.
      </p>

      <h2>Use of the service</h2>
      <ul>
        <li>You may use Gatelet to gate links behind a CAPTCHA or password challenge.</li>
        <li>
          You must not use Gatelet to distribute malware, illegal content, spam, or anything that
          violates applicable law.
        </li>
        <li>
          You must not attempt to circumvent rate limits, abuse detection, or any other protective
          mechanism.
        </li>
        <li>Gates are public by slug — do not gate content that must stay confidential.</li>
      </ul>

      <h2>No warranties</h2>
      <p>
        Gatelet is provided <strong>as-is</strong>, without warranty of any kind. We make no
        guarantees of uptime, data retention, or fitness for a particular purpose.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the maximum extent permitted by law, Gatelet and its operators are not liable for any
        indirect, incidental, or consequential damages arising from your use of the service.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms at any time. Continued use of the service after changes are
        posted constitutes acceptance.
      </p>

      <h2>Contact</h2>
      <p>
        Questions: see the <a href="/abuse">abuse and contact page</a>.
      </p>
    </LegalPage>
  )
}

function AbusePage() {
  return (
    <LegalPage title="Report Abuse">
      <p className="legal-date">Last updated: May 2026</p>

      <p>
        If you have found a Gatelet gate that distributes harmful content, violates our terms, or
        links to illegal material, please report it.
      </p>

      <h2>How to report</h2>
      <p>
        Send an email to{' '}
        <a href="mailto:abuse@gatelet.app">abuse@gatelet.app</a> with the following information:
      </p>
      <ul>
        <li>The full gate URL (e.g. https://gatelet.app/your-slug)</li>
        <li>A brief description of why the gate violates our terms</li>
        <li>Any supporting evidence (screenshot, archived link, etc.)</li>
      </ul>

      <p>
        We aim to review reports within 48 hours and will take down gates that clearly violate our
        terms.
      </p>

      <h2>General contact</h2>
      <p>
        For questions unrelated to abuse, you can also reach us at{' '}
        <a href="mailto:hello@gatelet.app">hello@gatelet.app</a>.
      </p>
    </LegalPage>
  )
}

function SupportPage() {
  const homePageCtaLabel = useHomePageCtaLabel()
  const [isThankYouState] = useState(() => getSupportReturnState())
  const [supportState, setSupportState] = useState<'loading' | 'ready' | 'error'>(
    isThankYouState ? 'ready' : 'loading',
  )
  const [supportConfig, setSupportConfig] = useState<SupportConfig>({
    coverage: null,
    publishableKey: null,
    recurringLabel: null,
    monthlyAvailable: false,
    oneTimeAvailable: false,
  })
  const [selectedSupportMode, setSelectedSupportMode] = useState<SupportCheckoutMode | null>(null)
  const [checkoutState, setCheckoutState] = useState<
    'idle' | 'loading' | 'ready' | 'complete' | 'error'
  >('idle')
  const [checkoutMessage, setCheckoutMessage] = useState('')
  const [paymentCompleted, setPaymentCompleted] = useState(isThankYouState)
  const checkoutContainerRef = useRef<HTMLDivElement | null>(null)
  const checkoutInstanceRef = useRef<StripeEmbeddedCheckout | null>(null)

  useEffect(() => {
    if (isThankYouState) {
      return
    }

    let active = true

    async function loadSupportConfig() {
      try {
        const response = await fetch('/api/support', {
          headers: {
            accept: 'application/json',
          },
        })

        const payload = await readApiPayload<SupportConfigResponse>(response)

        if (!active) {
          return
        }

        if (!response.ok || !payload?.ok) {
          setSupportState('error')
          return
        }

        setSupportConfig(payload.support)
        setSupportState('ready')
      } catch {
        if (!active) {
          return
        }

        setSupportState('error')
      }
    }

    void loadSupportConfig()

    return () => {
      active = false
    }
  }, [isThankYouState])

  const activeSupportMode =
    selectedSupportMode === 'one_time' && supportConfig.oneTimeAvailable
      ? selectedSupportMode
      : selectedSupportMode === 'monthly' && supportConfig.monthlyAvailable
        ? selectedSupportMode
        : getInitialSupportMode(supportConfig)

  useEffect(() => {
    const publishableKey = supportConfig.publishableKey

    if (
      supportState !== 'ready' ||
      paymentCompleted ||
      !publishableKey ||
      !activeSupportMode ||
      !checkoutContainerRef.current
    ) {
      return
    }

    let cancelled = false
    let embeddedCheckout: StripeEmbeddedCheckout | null = null

    setCheckoutState('loading')
    setCheckoutMessage('')

    void loadStripeApi()
      .then(async (stripeLoader) => {
        if (cancelled) {
          return
        }

        const stripe = stripeLoader(publishableKey)

        embeddedCheckout = await stripe.createEmbeddedCheckoutPage({
          fetchClientSecret: async () => {
            const response = await fetch('/api/support', {
              method: 'POST',
              headers: {
                accept: 'application/json',
                'content-type': 'application/json',
              },
              body: JSON.stringify({ mode: activeSupportMode }),
            })

            const payload = await readApiPayload<SupportCheckoutResponse | ApiError>(response)

            if (!response.ok || !payload || !payload.ok) {
              throw new Error(
                getApiErrorMessage(
                  payload as ApiError | null,
                  'Support checkout could not be created.',
                ),
              )
            }

            return payload.checkout.clientSecret
          },
          onComplete: () => {
            embeddedCheckout?.destroy()
            checkoutInstanceRef.current = null
            setPaymentCompleted(true)
            setCheckoutState('complete')
            setCheckoutMessage('Thank you for backing the small, stubborn gate.')
          },
        })

        if (cancelled || !checkoutContainerRef.current) {
          embeddedCheckout.destroy()
          return
        }

        checkoutInstanceRef.current = embeddedCheckout
        checkoutContainerRef.current.innerHTML = ''
        embeddedCheckout.mount(checkoutContainerRef.current)
        setCheckoutState('ready')
      })
      .catch((error) => {
        if (cancelled) {
          return
        }

        setCheckoutState('error')
        setCheckoutMessage(formatSupportCheckoutError(error))
      })

    return () => {
      cancelled = true
      checkoutInstanceRef.current?.destroy()
      checkoutInstanceRef.current = null
    }
  }, [activeSupportMode, paymentCompleted, supportConfig, supportState])

  const hasEmbeddedCheckout = Boolean(supportConfig.oneTimeAvailable || supportConfig.monthlyAvailable)
  const showThankYouState = isThankYouState || paymentCompleted
  const supportOptions = [
    {
      value: 'one_time',
      label: 'One-time support',
      description: 'A single useful nudge.',
      available: supportConfig.oneTimeAvailable,
    },
    {
      value: 'monthly',
      label: supportConfig.recurringLabel ?? 'Recurring support',
      description: getRecurringSupportDescription(supportConfig.recurringLabel),
      available: supportConfig.monthlyAvailable,
    },
  ] satisfies Array<{
    value: SupportCheckoutMode
    label: string
    description: string
    available: boolean
  }>

  return (
    <div className="screen screen--narrow">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>
        <nav className="nav">
          <a href="/">{homePageCtaLabel}</a>
        </nav>
      </header>

      <div className="support-shell">
        <main className="card support-card support-card--quiet stack">
          {showThankYouState ? (
            <>
              <p className="caption">Thank you</p>
              <h1>Thank you for backing Gatelet.</h1>

              <p className="support-lede">
                Your support keeps the tool small, useful, and slightly annoying to the systems
                that deserve it.
              </p>

              <div className="support-thanks stack">
                <p>
                  Thank you for helping keep the anti-bot part functional instead of decorative.
                </p>
                <p>
                  Thank you for funding the unglamorous work: uptime, storage, logs, and the
                  occasional cleanup after someone gets inventive.
                </p>
              </div>

              <div className="actions">
                <a className="button" href="/">
                  {homePageCtaLabel}
                </a>
              </div>
            </>
          ) : (
            <>
              <p className="caption">Support Gatelet</p>
              <h1>Help keep Gatelet mildly inconvenient.</h1>

              <p className="support-lede">
                Gatelet exists to add a justified amount of hassle for bots, scrapers, and lazy AI
                ingestion.
              </p>

              <p>
                If Gatelet was helpful, consider donating. Your support pays for hosting, storage, bandwidth, and the recurring
                chore of abuse cleanup. Nothing mystical here. It is mostly infrastructure and
                maintenance.
              </p>

              {supportState === 'ready' && supportConfig.coverage ? (
                <SupportFundingMeter coverage={supportConfig.coverage} />
              ) : null}

              {supportState === 'loading' ? (
                <div className="placeholder">Loading support options…</div>
              ) : null}

              {supportState === 'ready' && hasEmbeddedCheckout ? (
                <div className="support-checkout stack">
                  <p className="caption">Secure support checkout</p>

                  <div className="support-option-grid">
                    {supportOptions.filter((option) => option.available).map((option) => {
                      const selected = option.value === activeSupportMode

                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={`support-option ${selected ? 'support-option--selected' : ''}`}
                          onClick={() => setSelectedSupportMode(option.value)}
                        >
                          <span className="support-option__label">{option.label}</span>
                          <span className="support-option__description">{option.description}</span>
                        </button>
                      )
                    })}
                  </div>

                  <p className="helper">
                    Card details go straight to Stripe inside the embedded checkout form.
                  </p>

                  {checkoutState === 'loading' ? (
                    <div className="placeholder">Loading secure checkout…</div>
                  ) : null}

                  {checkoutState === 'error' ? (
                    <p className="helper helper--error">{checkoutMessage}</p>
                  ) : null}

                  <div
                    ref={checkoutContainerRef}
                    className={`support-embedded-checkout ${checkoutState === 'ready' ? 'support-embedded-checkout--ready' : ''}`}
                  />
                </div>
              ) : null}

              {supportState === 'error' || (supportState === 'ready' && !hasEmbeddedCheckout) ? (
                <div className="support-checkout support-fallback stack">
                  <p className="caption">Support options</p>

                  <p className="helper">
                    Stripe checkout is the only accepted support method here, and it is not
                    configured on this deployment yet.
                  </p>
                </div>
              ) : null}
            </>
          )}
        </main>

        <aside className="card support-aside">
          <SupportGoosePanel isThankYouState={showThankYouState} />
        </aside>
      </div>

      <SiteFooter />
    </div>
  )
}

function App() {
  const currentPathname = typeof window === 'undefined' ? '/' : window.location.pathname
  const currentRoute = getCurrentRoute()

  useDocumentMetadata(currentPathname)

  if (currentRoute === 'denied') {
    return <FailurePage />
  }

  if (currentRoute === 'privacy') {
    return <PrivacyPage />
  }

  if (currentRoute === 'terms') {
    return <TermsPage />
  }

  if (currentRoute === 'abuse') {
    return <AbusePage />
  }

  if (currentRoute === 'support') {
    return <SupportPage />
  }

  if (currentRoute) {
    return <GateRouteShell slug={currentRoute} />
  }

  return <BuilderPage />
}

export default App
