import { posix } from 'node:path'

/** An `<a>` tag's href, quoted with `"` or `'`, or unquoted. */
const ANCHOR = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi

const decode = (path: string): string => {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/**
 * The file a page is written to, relative to the output folder: `/` → `index.html`, `/docs/routing` →
 * `docs/routing.html` (or `docs/routing/index.html`). A path with an extension (`/feed.xml`) keeps its name.
 */
export function exportFileName(path: string, style: 'html' | 'directory'): string {
  const trimmed = decode(path).replace(/^\/+|\/+$/g, '')
  if (trimmed === '') return 'index.html'
  if (posix.extname(trimmed) !== '') return trimmed
  return style === 'directory' ? `${trimmed}/index.html` : `${trimmed}.html`
}

/**
 * The paths a page links to on the same site (the origin of `baseUrl`): resolved against the page's URL, decoded,
 * without query, hash or a trailing slash, each once, in document order. Links to other origins, `mailto:`, `tel:`,
 * `javascript:` and to an anchor on the same page are left out.
 */
export function sameSiteLinks(html: string, pageUrl: string, baseUrl: string): string[] {
  const origin = new URL(baseUrl).origin
  const found: string[] = []
  const seen = new Set<string>()
  for (const match of html.matchAll(ANCHOR)) {
    const href = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (href === '' || href.startsWith('#')) continue
    const path = sitePath(href, pageUrl, origin)
    if (path === undefined || seen.has(path)) continue
    seen.add(path)
    found.push(path)
  }
  return found
}

/**
 * The site's path a link or a redirect's location points at, without its query, hash or trailing slash, decoded; or
 * undefined for another origin or a URL that doesn't parse.
 */
export function sitePath(href: string, pageUrl: string, origin: string): string | undefined {
  let url: URL
  try {
    url = new URL(href, pageUrl)
  } catch {
    return undefined
  }
  if (url.origin !== new URL(origin).origin) return undefined
  return decode(url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname)
}
