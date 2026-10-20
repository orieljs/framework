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

/** The scripts the pages so far had in their bodies, as written: a `data-navigate-once` one among them doesn't run again. */
const seenScripts = new Set<string>()
const scriptKey = (script: Element) => script.outerHTML.replace(/\s+/g, '')

/** A copy of a script that runs once inserted: the ones a DOMParser makes never do (Livewire's cloneScriptTag()). */
function runnable(script: HTMLScriptElement): HTMLScriptElement {
  const copy = document.createElement('script')
  copy.textContent = script.textContent
  copy.async = script.async
  for (const { name, value } of Array.from(script.attributes)) copy.setAttribute(name, value)
  return copy
}

/**
 * A script the browser fetches and runs, so its `load` or `error` fires: one with a `src`, no `nomodule`, and no type
 * or a JavaScript one (or `module`). A `text/plain` one (a consent manager's) or a `nomodule` one never loads.
 */
const fetches = (script: HTMLScriptElement) =>
  script.src !== '' &&
  !script.noModule &&
  /^((text|application)\/((x-)?(java|ecma)script|javascript1\.[0-5]|jscript|livescript)|module)?$/i.test(script.type.trim())

/**
 * Head elements merge: new title and meta replace the old ones; stylesheets and scripts already loaded stay (a script
 * doesn't run twice), and the new page's other scripts are added and run. Resolves once the added scripts the browser
 * fetches have loaded (or failed), as Livewire waits for them.
 */
function mergeHead(head: HTMLHeadElement): Promise<unknown> {
  const kept = new Set(['LINK', 'STYLE', 'SCRIPT'])
  const incoming = Array.from(head.children)
  const current = Array.from(document.head.children)
  const loads: Array<Promise<unknown>> = []
  for (const el of current) if (!kept.has(el.tagName) && !incoming.some((other) => other.isEqualNode(el))) el.remove()
  for (const el of incoming) {
    if (current.some((other) => other.isEqualNode(el))) continue
    if (el.tagName !== 'SCRIPT') {
      document.head.appendChild(document.importNode(el, true))
      continue
    }
    const script = runnable(el as HTMLScriptElement)
    if (fetches(script)) loads.push(new Promise((resolve) => ['load', 'error'].forEach((type) => script.addEventListener(type, resolve, { once: true }))))
    document.head.appendChild(script)
  }
  return Promise.all(loads)
}

/**
 * The new page's body in place of the old one, its scripts made to run as they would on a full load, except a
 * `data-navigate-once` script an earlier page already ran (Livewire's).
 */
function swapBody(body: HTMLElement): void {
  for (const script of Array.from(document.body.querySelectorAll('script'))) seenScripts.add(scriptKey(script))
  const adopted = document.adoptNode(body)
  for (const script of Array.from(adopted.querySelectorAll('script'))) {
    if (script.hasAttribute('data-navigate-once') && seenScripts.has(scriptKey(script))) continue
    script.replaceWith(runnable(script))
  }
  document.body.replaceWith(adopted)
}

/** The assets a head tracks (`data-navigate-track`, on the tags vite() writes): their URLs, or their text. */
const trackedAssets = (head: HTMLHeadElement) =>
  Array.from(head.querySelectorAll('[data-navigate-track]')).map((el) => el.getAttribute('src') ?? el.getAttribute('href') ?? el.outerHTML)

/** Whether the next page tracks an asset this one doesn't have: a new build, which a full load starts cleanly. */
function assetsChanged(head: HTMLHeadElement): boolean {
  const current = new Set(trackedAssets(document.head))
  return trackedAssets(head).some((asset) => !current.has(asset))
}

/** Counts the navigations, so one that a later one overtook while it waited stops there. */
let visits = 0

/**
 * o:navigate: fetches the page, merges <head> (and waits for its new scripts to load), pushes the URL, swaps <body>
 * (its scripts run) and starts the new page's components.
 */
export async function navigate(url: string, push = true): Promise<void> {
  const target = new URL(url, window.location.href)
  if (target.origin !== window.location.origin) {
    window.location.href = target.href
    return
  }
  const proceed = window.dispatchEvent(new window.CustomEvent('live:navigate', { detail: { url: target.href }, cancelable: true }))
  if (!proceed) return
  const visit = ++visits
  let page: Page
  try {
    page = await (prefetched.get(target.href) ?? fetchPage(target.href))
  } catch {
    // The page couldn't be fetched (offline, a network error): a full page load instead of a link that does nothing.
    prefetched.delete(target.href)
    if (visit === visits) window.location.href = target.href
    return
  }
  // A later navigation started while this one waited (here, or for the head's scripts below): its page is shown.
  if (visit !== visits) return
  // A redirect led to another origin: load that page in full, so none of its scripts run in this page's origin.
  if (new URL(page.url, window.location.href).origin !== window.location.origin) {
    window.location.href = page.url
    return
  }
  prefetched.clear()
  const parsed = new window.DOMParser().parseFromString(page.html, 'text/html')
  // After a deploy the page's tracked assets are new builds: load it in full rather than run them beside the old ones.
  if (assetsChanged(parsed.head)) {
    window.location.href = page.url
    return
  }
  // As on a full load: the head's new scripts first, then the body's (which may use what they define). The old page
  // stays live, at its own URL, while they load.
  await mergeHead(parsed.head)
  if (visit !== visits) return
  if (push) {
    if ((window.history.state as { live?: true } | null)?.live !== true) window.history.replaceState({ live: true }, '', window.location.href)
    window.history.pushState({ live: true }, '', page.url)
  }
  for (const component of components.values()) component.destroy()
  components.clear()
  swapBody(parsed.body)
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
