import { describe, expect, it } from 'vitest'

import { onRequestGet } from '../../functions/[[path]]'
import { buildPageMetadata } from '../../lib/metadata'

describe('buildPageMetadata', () => {
  it('returns improved homepage metadata', () => {
    expect(buildPageMetadata('/', 'https://gatelet.app')).toEqual({
      title: 'Gatelet | Gate Links Behind CAPTCHA or Password',
      shareTitle: 'Gatelet | Gate Links Behind CAPTCHA or Password',
      description:
        'Gate links behind CAPTCHA, a password, or both. Gatelet creates public challenge pages that slow bots, scrapers, and lazy AI ingestion.',
      canonicalUrl: 'https://gatelet.app/',
      imageUrl: 'https://gatelet.app/og-image.png',
      imageAlt:
        'Gatelet social preview card showing a branded gate panel with CAPTCHA, password, and redirect markers.',
      imageWidth: 1200,
      imageHeight: 630,
      robotsDirective: null,
    })
  })

  it('returns slug-specific metadata for public gate routes', () => {
    expect(buildPageMetadata('/office-hours', 'https://gatelet.app')).toEqual({
      title: '/office-hours | Gatelet',
      shareTitle: '/office-hours',
      description:
        'Protected Gatelet link at /office-hours. Complete the configured checks to unlock the destination.',
      canonicalUrl: 'https://gatelet.app/office-hours',
      imageUrl: 'https://gatelet.app/og-image.png',
      imageAlt: 'Gatelet social preview for /office-hours.',
      imageWidth: 1200,
      imageHeight: 630,
      robotsDirective: 'noindex, nofollow, noarchive',
    })
  })

  it('returns noindex metadata for the denied page', () => {
    expect(buildPageMetadata('/denied', 'https://gatelet.app')).toEqual({
      title: 'Access Denied | Gatelet',
      shareTitle: 'Access Denied',
      description: 'Gatelet blocked access after repeated failed verification attempts.',
      canonicalUrl: 'https://gatelet.app/denied',
      imageUrl: 'https://gatelet.app/og-image.png',
      imageAlt: 'Gatelet social preview for Access Denied.',
      imageWidth: 1200,
      imageHeight: 630,
      robotsDirective: 'noindex, nofollow, noarchive',
    })
  })
})

describe('onRequestGet metadata rewriting', () => {
  it('rewrites HTML title, social tags, and robots directives for slug routes', async () => {
    const response = await onRequestGet({
      request: new Request('https://gatelet.app/office-hours'),
      next: async () =>
        new Response(
          `<!doctype html>
<html lang="en">
  <head>
    <meta name="description" content="old description" />
    <meta property="og:title" content="old og title" />
    <meta property="og:description" content="old og description" />
    <meta property="og:url" content="https://gatelet.app/" />
    <meta property="og:image" content="https://gatelet.app/old-image.png" />
    <meta name="twitter:title" content="old twitter title" />
    <meta name="twitter:description" content="old twitter description" />
    <link rel="canonical" href="https://gatelet.app/" />
    <title>Gatelet</title>
  </head>
  <body></body>
</html>`,
          {
            headers: {
              'content-type': 'text/html; charset=utf-8',
            },
          },
        ),
    })

    const html = await response.text()

    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive')
    expect(html).toContain('<title>/office-hours | Gatelet</title>')
    expect(html).toContain('<meta property="og:title" content="/office-hours" />')
    expect(html).toContain(
      '<meta name="description" content="Protected Gatelet link at /office-hours. Complete the configured checks to unlock the destination." />',
    )
    expect(html).toContain(
      '<meta name="robots" content="noindex, nofollow, noarchive" />',
    )
    expect(html).toContain(
      '<meta property="og:url" content="https://gatelet.app/office-hours" />',
    )
    expect(html).toContain(
      '<meta property="og:image" content="https://gatelet.app/og-image.png" />',
    )
    expect(html).toContain(
      '<meta property="og:image:width" content="1200" />',
    )
    expect(html).toContain(
      '<meta property="og:image:height" content="630" />',
    )
    expect(html).toContain(
      '<meta property="og:image:alt" content="Gatelet social preview for /office-hours." />',
    )
    expect(html).toContain(
      '<meta name="twitter:card" content="summary_large_image" />',
    )
    expect(html).toContain(
      '<meta name="twitter:image" content="https://gatelet.app/og-image.png" />',
    )
    expect(html).toContain(
      '<link rel="canonical" href="https://gatelet.app/office-hours" />',
    )
  })

  it('passes through non-html responses untouched', async () => {
    const response = await onRequestGet({
      request: new Request('https://gatelet.app/favicon.png'),
      next: async () =>
        new Response('png-bytes', {
          headers: {
            'content-type': 'image/png',
          },
        }),
    })

    expect(await response.text()).toBe('png-bytes')
    expect(response.headers.get('content-type')).toBe('image/png')
  })

  it('keeps the homepage crawlable without robots suppression headers', async () => {
    const response = await onRequestGet({
      request: new Request('https://gatelet.app/'),
      next: async () =>
        new Response(
          `<!doctype html>
<html lang="en">
  <head>
    <title>Gatelet</title>
  </head>
  <body></body>
</html>`,
          {
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'X-Robots-Tag': 'noindex',
            },
          },
        ),
    })

    const html = await response.text()

    expect(response.headers.get('X-Robots-Tag')).toBeNull()
    expect(html).not.toContain('<meta name="robots"')
  })
})