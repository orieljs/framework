import { components } from './component'
import { cleanup, initialize } from './lifecycle'

interface Page {
  url: string
  html: string
}

const prefetched = new Map<string, Promise<Page>>()

async function fetchPage(url: string): Promise<Page> {
  const response = await window.fetch(url, { headers: { Accept: 'text/html, application/xhtml+xml', 'X-Oriel-Navigate': 'true' } })
  return { url: response.redirected && response.url !== '' ? response.url : url, html: await response.text() }
}

/** Starts loading a page before the click (o:navigate prefetches on mousedown, `-hover` on hover). */
export function prefetch(url: string): void {
  const href = new URL(url, window.location.href).href
  if (prefetched.has(href)) return
  const page = fetchPage(href)
  prefetched.set(href, page)
  // A failed prefetch is forgotten, so the click (or the next mousedown) fetches the page again.
  page.catch(() => {
    if (prefetched.get(href) === page) prefetched.delete(href)
  })
}

/** Head elements merge: new title and meta replace the old ones; stylesheets and scripts already loaded stay. */
function mergeHead(head: HTMLHeadElement): void {
  const kept = new Set(['LINK', 'STYLE', 'SCRIPT'])
  const incoming = Array.from(head.children)
  const current = Array.from(document.head.children)
  for (const el of current) if (!kept.has(el.tagName) && !incoming.some((other) => other.isEqualNode(el))) el.remove()
  for (const el of incoming) if (!current.some((other) => other.isEqualNode(el))) document.head.appendChild(document.importNode(el, true))
}

/** o:navigate: fetches the page, swaps <body>, merges <head>, pushes the URL and starts the new page's components. */
export async function navigate(url: string, push = true): Promise<void> {
  const target = new URL(url, window.location.href)
  if (target.origin !== window.location.origin) {
    window.location.href = target.href
    return
  }
  const proceed = window.dispatchEvent(new window.CustomEvent('live:navigate', { detail: { url: target.href }, cancelable: true }))
  if (!proceed) return
  let page: Page
  try {
    page = await (prefetched.get(target.href) ?? fetchPage(target.href))
  } catch {
    // The page couldn't be fetched (offline, a network error): a full page load instead of a link that does nothing.
    prefetched.delete(target.href)
    window.location.href = target.href
    return
  }
  prefetched.clear()
  const parsed = new window.DOMParser().parseFromString(page.html, 'text/html')
  if (push) {
    if ((window.history.state as { live?: true } | null)?.live !== true) window.history.replaceState({ live: true }, '', window.location.href)
    window.history.pushState({ live: true }, '', page.url)
  }
  for (const component of components.values()) component.destroy()
  components.clear()
  mergeHead(parsed.head)
  for (const { name } of Array.from(document.body.attributes)) document.body.removeAttribute(name)
  for (const { name, value } of Array.from(parsed.body.attributes)) document.body.setAttribute(name, value)
  document.body.innerHTML = parsed.body.innerHTML
  window.scrollTo(0, 0)
  initialize(document.body)
  cleanup()
  window.dispatchEvent(new window.CustomEvent('live:navigated', { detail: { url: page.url } }))
}

/** navigate() for links, history and redirects: if the swap fails too, the page loads in full. */
export function navigateOrLoad(url: string, push = true): void {
  navigate(url, push).catch(() => {
    window.location.href = url
  })
}

const timers = new WeakMap<Element, number>()

/** The link of an o:navigate click, mousedown or hover, or null. */
function navigateLink(event: Event): HTMLAnchorElement | null {
  const target = event.target as Element | null
  const link = target !== null && typeof target.closest === 'function' ? (target.closest('a') as HTMLAnchorElement | null) : null
  return link !== null && Array.from(link.attributes).some(({ name }) => /^o:navigate([.-]|$)/.test(name)) ? link : null
}

export function onNavigateEvent(event: Event): void {
  const link = navigateLink(event)
  if (link === null) return
  if (event.type === 'mouseover') {
    if (!Array.from(link.attributes).some(({ name }) => /^o:navigate[.-]hover$/.test(name))) return
    window.clearTimeout(timers.get(link))
    timers.set(link, window.setTimeout(() => prefetch(link.href), 60))
    return
  }
  const mouse = event as MouseEvent
  if (mouse.button !== 0 || mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey || (link.target !== '' && link.target !== '_self')) return
  if (event.type === 'mousedown') return prefetch(link.href)
  event.preventDefault()
  navigateOrLoad(link.href)
}

export function onPopState(event: PopStateEvent): void {
  if ((event.state as { live?: true } | null)?.live === true) navigateOrLoad(window.location.href, false)
}
