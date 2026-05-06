import { useState } from 'react'
import './App.css'

type GateMode = 'captcha' | 'password' | 'captcha_password'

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

function BuilderPage() {
  const [linksInput, setLinksInput] = useState('https://example.com/invite')
  const [slug, setSlug] = useState('drop')
  const [mode, setMode] = useState<GateMode>('captcha')
  const [password, setPassword] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>(
    'idle',
  )

  const parsedLinks = parseLinks(linksInput)
  const validLinks = parsedLinks.filter(isHttpUrl)
  const invalidLinks = parsedLinks.filter((entry) => !isHttpUrl(entry))
  const visibleLinks = validLinks.slice(0, MAX_LINKS)
  const overflowCount = Math.max(validLinks.length - MAX_LINKS, 0)
  const normalizedSlug = normalizeSlug(slug)
  const gateUrl = normalizedSlug
    ? `https://www.gatelet.com/${normalizedSlug}`
    : 'https://www.gatelet.com/your-gate'
  const requiresPassword = mode !== 'captcha'
  const passwordReady = !requiresPassword || password.trim().length >= 4
  const formReady =
    normalizedSlug.length > 0 &&
    visibleLinks.length > 0 &&
    invalidLinks.length === 0 &&
    passwordReady

  async function handleCopyUrl() {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setCopyState('unavailable')
      return
    }

    try {
      await navigator.clipboard.writeText(gateUrl)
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
              onChange={(event) => setLinksInput(event.target.value)}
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
                onChange={(event) => setSlug(event.target.value)}
                placeholder="drop"
              />
            </div>

            <button
              type="button"
              className="button button--ghost"
              onClick={() => setSlug(createRandomSlug())}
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
                  onChange={() => setMode(option.value)}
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
                type="text"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 4 characters"
              />
            </div>
          ) : null}

          <div className="actions">
            <button type="button" className="button" onClick={() => void handleCopyUrl()}>
              Copy URL
            </button>
            <a
              className={`button button--ghost ${normalizedSlug ? '' : 'button--disabled'}`}
              href={normalizedSlug ? `/${normalizedSlug}` : '#'}
              onClick={(event) => {
                if (!normalizedSlug) {
                  event.preventDefault()
                }
              }}
            >
              Open shell
            </a>
          </div>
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
              <dd>{formReady ? 'Ready' : 'Incomplete'}</dd>
            </div>
          </dl>

          {invalidLinks.length > 0 ? (
            <p className="notice notice--error">Invalid URLs present.</p>
          ) : null}

          {!passwordReady ? (
            <p className="notice notice--error">Password required for this mode.</p>
          ) : null}

          {overflowCount > 0 ? (
            <p className="notice">+{overflowCount} additional link{overflowCount === 1 ? '' : 's'}.</p>
          ) : null}

          <ul className="link-list">
            {visibleLinks.length > 0 ? (
              visibleLinks.map((link) => <li key={link}>{link}</li>)
            ) : (
              <li className="link-list__empty">No valid links yet.</li>
            )}
          </ul>

          <div className="summary-foot">
            <span className={`badge ${formReady ? 'badge--ready' : ''}`}>
              {formReady ? 'Ready' : 'Draft'}
            </span>
            <span className="muted">
              {copyState === 'copied'
                ? 'Copied'
                : copyState === 'unavailable'
                  ? 'Clipboard unavailable'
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

        <div className="chips">
          <span className="chip">CAPTCHA</span>
          <span className="chip">Password</span>
          <span className="chip">Both</span>
        </div>

        <div className="field">
          <label htmlFor="route-password">Password</label>
          <input
            id="route-password"
            type="password"
            placeholder="Pending API wiring"
          />
        </div>

        <div className="placeholder">Turnstile placeholder</div>

        <div className="actions">
          <button type="button" className="button" disabled>
            Unlock
          </button>
          <span className="muted">Pending API wiring.</span>
        </div>
      </main>
    </div>
  )
}

function App() {
  const currentRoute = getCurrentRoute()

  if (currentRoute) {
    return <GateRouteShell slug={currentRoute} />
  }

  return <BuilderPage />
}

export default App
