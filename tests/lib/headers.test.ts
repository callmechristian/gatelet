import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const headersFile = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')

describe('public/_headers', () => {
  it('sets the safe headers for every path', () => {
    expect(headersFile).toMatch(/^\/\*$/m)
    expect(headersFile).toContain('X-Content-Type-Options: nosniff')
    expect(headersFile).toContain('Referrer-Policy: strict-origin-when-cross-origin')
    expect(headersFile).toContain("Content-Security-Policy: frame-ancestors 'none'")
  })

  it('does not add a full CSP that could break Turnstile, Stripe or AdSense', () => {
    const policies = headersFile
      .split('\n')
      .filter((line) => line.trim().startsWith('Content-Security-Policy'))

    expect(policies).toHaveLength(1)
    expect(policies[0]).not.toMatch(/script-src|default-src|frame-src|connect-src|img-src/)
  })
})
