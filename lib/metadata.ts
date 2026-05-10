export type PageMetadata = {
  title: string
  shareTitle: string
  description: string
  canonicalUrl: string
  imageUrl: string
  imageAlt: string
  imageWidth: number
  imageHeight: number
  robotsDirective: string | null
}

const DEFAULT_SITE_ORIGIN = 'https://gatelet.app'
const SHARE_IMAGE_PATH = '/og-image.png'
const SHARE_IMAGE_WIDTH = 1200
const SHARE_IMAGE_HEIGHT = 630
const PRIVATE_ROUTE_ROBOTS_DIRECTIVE = 'noindex, nofollow, noarchive'

const HOME_TITLE = 'Gatelet | Gate Links Behind CAPTCHA or Password'
const HOME_DESCRIPTION =
  'Gate links behind CAPTCHA, a password, or both. Gatelet creates public challenge pages that slow bots, scrapers, and lazy AI ingestion.'
const HOME_IMAGE_ALT =
  'Gatelet social preview card showing a branded gate panel with CAPTCHA, password, and redirect markers.'

const STATIC_ROUTE_METADATA: Record<
  string,
  {
    title: string
    shareTitle?: string
    description: string
    robotsDirective?: string | null
  }
> = {
  '': {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
  support: {
    title: 'Support Gatelet',
    description:
      'Help fund Gatelet hosting, storage, bandwidth, and abuse cleanup so the gate stays small and functional.',
  },
  privacy: {
    title: 'Privacy Policy | Gatelet',
    shareTitle: 'Gatelet Privacy Policy',
    description: 'Read how Gatelet stores gate, access, and abuse-control data.',
  },
  terms: {
    title: 'Terms of Service | Gatelet',
    shareTitle: 'Gatelet Terms of Service',
    description: 'Read the terms that govern Gatelet gate creation and access.',
  },
  abuse: {
    title: 'Report Abuse | Gatelet',
    shareTitle: 'Report Abuse | Gatelet',
    description: 'Report a Gatelet route that violates the service terms.',
  },
  denied: {
    title: 'Access Denied | Gatelet',
    shareTitle: 'Access Denied',
    description: 'Gatelet blocked access after repeated failed verification attempts.',
    robotsDirective: PRIVATE_ROUTE_ROBOTS_DIRECTIVE,
  },
}

function normalizeRouteKey(pathname: string) {
  return pathname.toLowerCase().trim().replace(/^\/+|\/+$/g, '')
}

function normalizeGateSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

function buildImageUrl(origin: string) {
  return new URL(SHARE_IMAGE_PATH, origin).toString()
}

function buildImageAlt(shareTitle: string) {
  if (shareTitle === HOME_TITLE) {
    return HOME_IMAGE_ALT
  }

  return `Gatelet social preview for ${shareTitle}.`
}

export function buildPageMetadata(pathname: string, origin = DEFAULT_SITE_ORIGIN): PageMetadata {
  const routeKey = normalizeRouteKey(pathname)
  const staticRoute = STATIC_ROUTE_METADATA[routeKey]
  const resolvedOrigin = origin.trim() || DEFAULT_SITE_ORIGIN

  if (staticRoute) {
    const canonicalPath = routeKey ? `/${routeKey}` : '/'

    return {
      title: staticRoute.title,
      shareTitle: staticRoute.shareTitle ?? staticRoute.title,
      description: staticRoute.description,
      canonicalUrl: new URL(canonicalPath, resolvedOrigin).toString(),
      imageUrl: buildImageUrl(resolvedOrigin),
      imageAlt: buildImageAlt(staticRoute.shareTitle ?? staticRoute.title),
      imageWidth: SHARE_IMAGE_WIDTH,
      imageHeight: SHARE_IMAGE_HEIGHT,
      robotsDirective: staticRoute.robotsDirective ?? null,
    }
  }

  const normalizedSlug = normalizeGateSlug(pathname)
  const slugPath = normalizedSlug ? `/${normalizedSlug}` : '/'

  if (!normalizedSlug) {
    return {
      title: HOME_TITLE,
      shareTitle: HOME_TITLE,
      description: HOME_DESCRIPTION,
      canonicalUrl: new URL('/', resolvedOrigin).toString(),
      imageUrl: buildImageUrl(resolvedOrigin),
      imageAlt: HOME_IMAGE_ALT,
      imageWidth: SHARE_IMAGE_WIDTH,
      imageHeight: SHARE_IMAGE_HEIGHT,
      robotsDirective: null,
    }
  }

  return {
    title: `${slugPath} | Gatelet`,
    shareTitle: slugPath,
    description: `Protected Gatelet link at ${slugPath}. Complete the configured checks to unlock the destination.`,
    canonicalUrl: new URL(slugPath, resolvedOrigin).toString(),
    imageUrl: buildImageUrl(resolvedOrigin),
    imageAlt: buildImageAlt(slugPath),
    imageWidth: SHARE_IMAGE_WIDTH,
    imageHeight: SHARE_IMAGE_HEIGHT,
    robotsDirective: PRIVATE_ROUTE_ROBOTS_DIRECTIVE,
  }
}