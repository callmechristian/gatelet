import { useEffect, useRef, useState } from 'react'
import './App.css'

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

type PublicGate = {
  slug: string
  mode: GateMode
  passAction: PassAction
  linkCount: number
  requiresPassword: boolean
  requiresCaptcha: boolean
  captchaConfigured: boolean
  captchaSiteKey: string | null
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

declare global {
  interface Window {
    turnstile?: TurnstileApi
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

function parseLinks(value: string) {
  return value
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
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

function getCurrentRoute() {
  if (typeof window === 'undefined') {
    return ''
  }

  return window.location.pathname.replace(/^\/+|\/+$/g, '')
}

// ── Donation / legal constants ────────────────────────────────────────────────
// Replace DONATE_URL with the real donation page once configured.
const DONATE_URL = '#donate'

function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>
        <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className="footer-donate">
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
    return 'https://www.gatelet.com'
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
  return payload?.message ?? fallback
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

function BuilderPage() {
  const [linksInput, setLinksInput] = useState('https://example.com/invite')
  const [slug, setSlug] = useState('drop')
  const [mode, setMode] = useState<GateMode>('captcha')
  const [passAction, setPassAction] = useState<PassAction>('reveal')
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
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>(
    'idle',
  )

  const parsedLinks = parseLinks(linksInput)
  const validLinks = parsedLinks.filter(isHttpUrl)
  const invalidLinks = parsedLinks.filter((entry) => !isHttpUrl(entry))
  const visibleLinks = validLinks.slice(0, MAX_LINKS)
  const overflowCount = Math.max(validLinks.length - MAX_LINKS, 0)
  const normalizedSlug = normalizeSlug(slug)
  const slugReady = normalizedSlug.length >= 3
  const slugAvailable = slugStatus === 'available'
  const draftGateUrl = normalizedSlug
    ? `${getAppOrigin()}/${normalizedSlug}`
    : `${getAppOrigin()}/your-gate`
  const gateUrl = createdGate?.url ?? draftGateUrl
  const requiresPassword = mode !== 'captcha'
  const requiresSingleLink = passAction === 'redirect'
  const passwordReady = !requiresPassword || password.trim().length >= 4
  const passActionReady = !requiresSingleLink || validLinks.length === 1
  const formReady =
    slugReady &&
    slugAvailable &&
    validLinks.length > 0 &&
    invalidLinks.length === 0 &&
    passwordReady &&
    passActionReady &&
    overflowCount === 0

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
              'Could not check path. If you are running locally, use npm run dev.',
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
        setSlugMessage('Could not check path. If you are running locally, use npm run dev.')
      }
    }, 250)

    return () => {
      abortController.abort()
      window.clearTimeout(timer)
    }
  }, [createdGate, normalizedSlug])

  async function handleCreateGate() {
    if (!formReady || createState === 'submitting' || createdGate) {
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
          slug: normalizedSlug,
          mode,
          passAction,
          password: requiresPassword ? password.trim() : undefined,
          links: validLinks,
        }),
      })

      const payload = await readApiPayload<CreateGateResponse | ApiError>(response)

      if (!response.ok || !payload || !payload.ok) {
        setCreateState('error')
        setCreateMessage(
          getApiErrorMessage(
            payload as ApiError | null,
            'Could not create gate. If you are running locally, use npm run dev.',
          ),
        )
        return
      }

      setCreatedGate(payload.gate)
      setCreateState('success')
      setCreateMessage('Gate created.')
    } catch {
      setCreateState('error')
      setCreateMessage('Could not create gate. If you are running locally, use npm run dev.')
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

        <nav className="nav">
          <a href="/api/health">Health</a>
        </nav>
      </header>

      <main className="layout">
        <section className="card stack">
          <div className="field">
            <label htmlFor="links">Links</label>
            <textarea
              id="links"
              rows={6}
              value={linksInput}
              onChange={(event) => {
                resetCreationState()
                setLinksInput(event.target.value)
              }}
              placeholder="One URL per line"
            />
            <p className="helper">Up to {MAX_LINKS} links in the builder.</p>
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
              <label
                key={option.value}
                className={`mode ${passAction === option.value ? 'mode--active' : ''}`}
              >
                <input
                  type="radio"
                  name="pass-action"
                  value={option.value}
                  checked={passAction === option.value}
                  onChange={() => {
                    resetCreationState()
                    setPassAction(option.value)
                  }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>

          {requiresSingleLink ? (
            <p className="helper">Immediate redirect requires exactly one destination URL.</p>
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

        <aside className="card card--aside stack">
          <div>
            <p className="caption">URL</p>
            <code className="inline-code">{gateUrl}</code>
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
            <p className="notice notice--error">Invalid URLs present.</p>
          ) : null}

          {!passwordReady ? (
            <p className="notice notice--error">Password required for this mode.</p>
          ) : null}

          {!passActionReady ? (
            <p className="notice notice--error">Immediate redirect requires exactly one link.</p>
          ) : null}

          {overflowCount > 0 ? (
            <p className="notice notice--error">
              Remove {overflowCount} extra link{overflowCount === 1 ? '' : 's'} to stay within the limit.
            </p>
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
                    : 'Local draft'}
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
              'Gate unavailable. If you are running locally, use npm run preview:cf.',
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
        setMessage('Gate unavailable. If you are running locally, use npm run preview:cf.')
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

      setMessage('Unlock failed. If you are running locally, use npm run preview:cf.')
    }
  }

  const canUnlock =
    gateState === 'ready' &&
    unlockState !== 'submitting' &&
    unlockState !== 'success' &&
    (!requiresCaptcha || Boolean(gate?.captchaConfigured && captchaToken.trim())) &&
    (!requiresPassword || password.trim().length > 0)

  return (
    <div className="screen screen--narrow">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>

        <nav className="nav">
          <a href="/">Back</a>
        </nav>
      </header>

      <main className="card gate-card stack">
        <div className="gate-head">
          <p className="caption">Route</p>
          <h1>/{displaySlug}</h1>
        </div>

        {gateState === 'loading' ? <div className="placeholder">Loading gate…</div> : null}

        {gateState === 'notfound' || gateState === 'error' ? (
          <p className="notice notice--error">{message}</p>
        ) : null}

        {gate ? (
          <>
            <div className="chips">
              <span className={`chip ${gate.mode === 'captcha' ? 'chip--active' : ''}`}>
                CAPTCHA
              </span>
              <span className={`chip ${gate.mode === 'password' ? 'chip--active' : ''}`}>
                Password
              </span>
              <span className={`chip ${gate.mode === 'captcha_password' ? 'chip--active' : ''}`}>
                Both
              </span>
            </div>

            <dl className="summary-grid">
              <div>
                <dt>Mode</dt>
                <dd>{formatMode(gate.mode)}</dd>
              </div>
              <div>
                <dt>On pass</dt>
                <dd>{formatPassAction(gate.passAction)}</dd>
              </div>
              <div>
                <dt>Links</dt>
                <dd>{gate.linkCount}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{unlockState === 'success' ? 'Unlocked' : 'Locked'}</dd>
              </div>
            </dl>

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

            <p className="helper">
              {redirectsOnPass
                ? 'Successful pass redirects immediately to the stored destination.'
                : 'Successful pass reveals the stored links below.'}
            </p>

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
  return (
    <div className="screen screen--narrow">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>

        <nav className="nav">
          <a href="/">Back</a>
        </nav>
      </header>

      <main className="card gate-card stack">
        <div className="gate-head">
          <p className="caption">Access denied</p>
          <h1>/denied</h1>
        </div>

        <p className="notice notice--error">
          That challenge failed. This is the local fallback page for failed gate access.
        </p>

        <p className="helper">
          Set FAILURE_REDIRECT_URL to send failed attempts to your external ad destination.
        </p>

        <div className="actions">
          <a className="button" href="/">
            Gate your own link
          </a>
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
  return (
    <div className="screen screen--narrow">
      <header className="bar">
        <a className="brand" href="/">
          Gatelet
        </a>
        <nav className="nav">
          <a href="/">Home</a>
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
        <a href="mailto:abuse@gatelet.com">abuse@gatelet.com</a> with the following information:
      </p>
      <ul>
        <li>The full gate URL (e.g. https://gatelet.com/your-slug)</li>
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
        <a href="mailto:hello@gatelet.com">hello@gatelet.com</a>.
      </p>
    </LegalPage>
  )
}

function App() {
  const currentRoute = getCurrentRoute()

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

  if (currentRoute) {
    return <GateRouteShell slug={currentRoute} />
  }

  return <BuilderPage />
}

export default App
