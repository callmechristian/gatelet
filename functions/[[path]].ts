import { buildPageMetadata } from '../lib/metadata'

type HtmlRequestContext = {
  request: Request
  next: () => Promise<Response>
}

function escapeHtmlAttribute(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function replaceTag(html: string, pattern: RegExp, replacement: string) {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement)
  }

  return html.replace(/<\/head>/i, `  ${replacement}\n  </head>`)
}

function upsertMetaTag(
  html: string,
  attributeName: 'name' | 'property',
  attributeValue: string,
  content: string,
) {
  const escapedAttributeValue = escapeRegExp(attributeValue)
  const tag = `<meta ${attributeName}="${attributeValue}" content="${escapeHtmlAttribute(content)}" />`
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attributeName}=["']${escapedAttributeValue}["'][^>]*>`,
    'i',
  )

  return replaceTag(html, pattern, tag)
}

function upsertCanonicalLink(html: string, href: string) {
  const tag = `<link rel="canonical" href="${escapeHtmlAttribute(href)}" />`

  return replaceTag(html, /<link\s+[^>]*rel=["']canonical["'][^>]*>/i, tag)
}

function injectPageMetadata(html: string, request: Request) {
  const url = new URL(request.url)
  const metadata = buildPageMetadata(url.pathname, url.origin)

  let nextHtml = replaceTag(
    html,
    /<title>.*?<\/title>/is,
    `<title>${escapeHtmlAttribute(metadata.title)}</title>`,
  )

  nextHtml = upsertMetaTag(nextHtml, 'name', 'description', metadata.description)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:title', metadata.shareTitle)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:description', metadata.description)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:url', metadata.canonicalUrl)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:image', metadata.imageUrl)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:image:width', `${metadata.imageWidth}`)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:image:height', `${metadata.imageHeight}`)
  nextHtml = upsertMetaTag(nextHtml, 'property', 'og:image:alt', metadata.imageAlt)
  nextHtml = upsertMetaTag(nextHtml, 'name', 'twitter:card', 'summary_large_image')
  nextHtml = upsertMetaTag(nextHtml, 'name', 'twitter:title', metadata.shareTitle)
  nextHtml = upsertMetaTag(nextHtml, 'name', 'twitter:description', metadata.description)
  nextHtml = upsertMetaTag(nextHtml, 'name', 'twitter:image', metadata.imageUrl)
  nextHtml = upsertMetaTag(nextHtml, 'name', 'twitter:image:alt', metadata.imageAlt)

  if (metadata.robotsDirective) {
    nextHtml = upsertMetaTag(nextHtml, 'name', 'robots', metadata.robotsDirective)
  }

  nextHtml = upsertCanonicalLink(nextHtml, metadata.canonicalUrl)

  return nextHtml
}

export async function onRequestGet(context: HtmlRequestContext) {
  const response = await context.next()
  const contentType = response.headers.get('content-type') ?? ''

  if (!contentType.includes('text/html')) {
    return response
  }

  const html = await response.text()
  const headers = new Headers(response.headers)
  const url = new URL(context.request.url)
  const metadata = buildPageMetadata(url.pathname, url.origin)

  if (metadata.robotsDirective) {
    headers.set('X-Robots-Tag', metadata.robotsDirective)
  } else {
    headers.delete('X-Robots-Tag')
  }

  headers.delete('content-length')

  return new Response(injectPageMetadata(html, context.request), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}