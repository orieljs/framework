import { InertiaSsrGateway, type Htmlable, type InertiaPage, type InertiaSsrResponse } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** Markup the view renderer emits as-is (Htmlable, like View's HtmlString; Inertia can't import View). */
export class InertiaHtml implements Htmlable {
  constructor(private readonly html: string) {}

  toHtml(): string {
    return this.html
  }

  toString(): string {
    return this.html
  }
}

/**
 * The page as JSON for a <script type="application/json"> element: `/` is escaped (the protocol requires it) and
 * `<`, `>` are \u-escaped so the JSON can never close the script element. No HTML entities.
 */
export function pageJson(page: InertiaPage): string {
  return JSON.stringify(page).replace(/\//g, '\\/').replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
}

/** The client-side-rendered mount point: the page script, then the empty root element (Laravel's @inertia). */
export function pageMarkup(page: InertiaPage, id = 'app'): string {
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, '')
  return `<script data-page="${safeId}" type="application/json">${pageJson(page)}</script><div id="${safeId}"></div>`
}

/** One SSR dispatch per page object, shared by inertiaHead() and inertiaBody() (Laravel's $__inertiaSsrResponse). */
const dispatched = new WeakMap<InertiaPage, Promise<InertiaSsrResponse | undefined>>()

function ssr(page: InertiaPage): Promise<InertiaSsrResponse | undefined> {
  let pending = dispatched.get(page)
  if (pending === undefined) {
    const container = currentContainer()
    pending = container?.bound(InertiaSsrGateway) ? container.make(InertiaSsrGateway).dispatch(page) : Promise.resolve(undefined)
    dispatched.set(page, pending)
  }
  return pending
}

/**
 * The view creates both the head and the body promise before it awaits either. When rendering stops at the head
 * (an SSR error with throw_on_error), the body's rejection must not also surface as an unhandled one.
 */
function handled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined)
  return promise
}

/** Laravel's @inertiaHead: the SSR head tags, or nothing when the page is rendered in the browser. */
export function inertiaHead(page: InertiaPage): Promise<InertiaHtml> {
  return handled(ssr(page).then((rendered) => new InertiaHtml(rendered?.head ?? '')))
}

/** Laravel's @inertia: the SSR body, else the page script and the empty mount element. */
export function inertiaBody(page: InertiaPage, id = 'app'): Promise<InertiaHtml> {
  return handled(ssr(page).then((rendered) => new InertiaHtml(rendered?.body ?? pageMarkup(page, id))))
}
