import { useEffect, useState } from 'react'
import './App.css'

type GateMode = 'captcha' | 'password' | 'captcha_password'

type ApiError = {
  ok: false
  error: string
  message: string
  redirectUrl?: string
}

type CreatedGate = {
  slug: string
  mode: GateMode
  linkCount: number
  url: string
}

type CreateGateResponse = {
  ok: true
  gate: CreatedGate
}

type PublicGate = {
  slug: string
  mode: GateMode
  linkCount: number
  requiresPassword: boolean
  requiresCaptcha: boolean
  captchaConfigured: boolean
}

type GateLookupResponse = {
  ok: true
  gate: PublicGate
}

type GateUnlockResponse = {
  ok: true
  links: string[]
}

const MAX_LINKS = 5

const protectionModes = [
  { value: 'captcha', label: 'CAPTCHA' },
  { value: 'password', label: 'Password' },
  { value: 'captcha_password', label: 'Both' },
] satisfies Array<{ value: GateMode; label: string }>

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

function getCurrentRoute() {
  if (typeof window === 'undefined') {
    return ''
  }

  return window.location.pathname.replace(/^\/+|\/+$/g, '')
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

function BuilderPage() {
  const [linksInput, setLinksInput] = useState('https://example.com/invite')
  const [slug, setSlug] = useState('drop')
  const [mode, setMode] = useState<GateMode>('captcha')
  const [password, setPassword] = useState('')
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
  const draftGateUrl = normalizedSlug
    ? `https://www.gatelet.com/${normalizedSlug}`
    : 'https://www.gatelet.com/your-gate'
  const gateUrl = createdGate?.url ?? draftGateUrl
  const requiresPassword = mode !== 'captcha'
  const passwordReady = !requiresPassword || password.trim().length >= 4
  const formReady =
    slugReady &&
    validLinks.length > 0 &&
    invalidLinks.length === 0 &&
    passwordReady &&
    overflowCount === 0

  function resetCreationState() {
    setCreateState('idle')
    setCreateMessage('')
    setCreatedGate(null)
    setCopyState('idle')
  }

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
            'Could not create gate. If you are running locally, use npm run preview:cf.',
          ),
        )
        return
      }

      setCreatedGate(payload.gate)
      setCreateState('success')
      setCreateMessage('Gate created.')
    } catch {
      setCreateState('error')
      setCreateMessage(
        'Could not create gate. If you are running locally, use npm run preview:cf.',
      )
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
                  setSlug(event.target.value)
                }}
                placeholder="drop"
              />
            </div>

            <button
              type="button"
              className="button button--ghost"
              onClick={() => {
                resetCreationState()
                setSlug(createRandomSlug())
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

          {invalidLinks.length > 0 ? (
            <p className="notice notice--error">Invalid URLs present.</p>
          ) : null}

          {!passwordReady ? (
            <p className="notice notice--error">Password required for this mode.</p>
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

  const requiresPassword = gate?.requiresPassword ?? false
  const requiresCaptcha = gate?.requiresCaptcha ?? false
  const helperMessage = requiresCaptcha
    ? gate?.captchaConfigured
      ? 'CAPTCHA verification UI is the next step. Password-only gates work now.'
      : 'CAPTCHA mode needs Turnstile configuration before unlock is available.'
    : ''

  async function handleUnlock() {
    if (!gate || unlockState === 'submitting' || requiresCaptcha) {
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
        setMessage(getApiErrorMessage(payload as ApiError | null, 'Unlock failed.'))
        return
      }

      setLinks(payload.links)
      setUnlockState('success')
    } catch {
      setUnlockState('idle')
      setLinks([])
      setMessage('Unlock failed. If you are running locally, use npm run preview:cf.')
    }
  }

  const canUnlock =
    gateState === 'ready' &&
    unlockState !== 'submitting' &&
    unlockState !== 'success' &&
    !requiresCaptcha &&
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

            {requiresCaptcha ? <div className="placeholder">{helperMessage}</div> : null}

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
                    ? 'Unlocked'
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
    </div>
  )
}

function App() {
  const currentRoute = getCurrentRoute()

  if (currentRoute === 'denied') {
    return <FailurePage />
  }

  if (currentRoute) {
    return <GateRouteShell slug={currentRoute} />
  }

  return <BuilderPage />
}

export default App
