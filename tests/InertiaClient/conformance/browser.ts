import { Window } from 'happy-dom'

/**
 * A happy-dom browser installed as soon as this module loads. Import it before anything that loads
 * @inertiajs/core: core decides at import time whether it runs in a browser (`typeof window`).
 *
 * Only the browser globals core and the adapters read are installed. Node's own fetch, Request, Response,
 * Headers, FormData, Blob and File stay in place: the Oriel server runs in the same process and needs them.
 */
const GLOBALS = [
  'window',
  'document',
  'location',
  'history',
  'navigator',
  'sessionStorage',
  'localStorage',
  'XMLHttpRequest',
  'HTMLElement',
  'HTMLAnchorElement',
  'HTMLButtonElement',
  'HTMLFormElement',
  'HTMLInputElement',
  'Element',
  'SVGElement',
  'HTMLSelectElement',
  'HTMLTextAreaElement',
  'HTMLOptionElement',
  'HTMLLabelElement',
  'HTMLTemplateElement',
  // Core's resetFormFields() (<Form>'s reset) checks a form's elements against these.
  'HTMLCollection',
  'RadioNodeList',
  'HTMLTitleElement',
  'DocumentFragment',
  'Comment',
  'ShadowRoot',
  'InputEvent',
  'FocusEvent',
  'SubmitEvent',
  'getSelection',
  'matchMedia',
  'ResizeObserver',
  'PointerEvent',
  'DOMParser',
  'Range',
  'NodeFilter',
  'TreeWalker',
  'Node',
  'Text',
  'Event',
  'CustomEvent',
  'KeyboardEvent',
  'MouseEvent',
  'PopStateEvent',
  'MutationObserver',
  'IntersectionObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'scrollTo',
] as const

export const browserWindow = new Window({
  url: 'http://127.0.0.1/',
  settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, navigation: { disableMainFrameNavigation: true } },
})

const scope = globalThis as unknown as Record<string, unknown>
for (const name of GLOBALS) {
  const value = (browserWindow as unknown as Record<string, unknown>)[name]
  Object.defineProperty(scope, name, {
    configurable: true,
    writable: true,
    // Window functions (getComputedStyle, requestAnimationFrame, …) must keep the window as `this`.
    value: typeof value === 'function' && /^[a-z]/.test(name) ? (value as (...args: unknown[]) => unknown).bind(browserWindow) : value,
  })
}

/** The installed document, typed by happy-dom (the monorepo's TypeScript program has no DOM lib). */
export const document = browserWindow.document

/** Loads `url` like a first visit: the server's HTML becomes the document. Cookies persist across visits. */
export async function visit(url: string): Promise<void> {
  browserWindow.happyDOM.setURL(url)
  const response = await browserWindow.fetch(url, { headers: { Accept: 'text/html' } })
  const parsed = new browserWindow.DOMParser().parseFromString(await response.text(), 'text/html')
  browserWindow.document.head.innerHTML = parsed.head.innerHTML
  browserWindow.document.body.innerHTML = parsed.body.innerHTML
}
