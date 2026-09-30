import { token } from './Container'
import type { RedirectResponse } from './Routing'
import type { Responsable } from './Support'

/** Infinite-scroll metadata for one prop (page.scrollProps[path]). */
export interface InertiaScrollProp {
  pageName: string
  previousPage: string | number | null
  nextPage: string | number | null
  currentPage: string | number | null
  reset: boolean
}

/** A once prop the client keeps between visits (page.onceProps[key]). `expiresAt` is epoch milliseconds. */
export interface InertiaOnceProp {
  prop: string
  expiresAt: number | null
}

/**
 * The Inertia page object (protocol v3, @inertiajs/core 3.x). Only component, props, url and version are always
 * present; the other fields are left out when empty or false.
 */
export interface InertiaPage {
  component: string
  props: Record<string, unknown>
  /** Path and query, never absolute: '/posts?page=2'. */
  url: string
  /** '' when the app has no asset version. */
  version: string
  sharedProps?: string[]
  mergeProps?: string[]
  prependProps?: string[]
  deepMergeProps?: string[]
  /** '<prop path>.<key field>', e.g. 'posts.data.id'. */
  matchPropsOn?: string[]
  /** Group name → prop paths loaded after the first render. */
  deferredProps?: Record<string, string[]>
  rescuedProps?: string[]
  scrollProps?: Record<string, InertiaScrollProp>
  onceProps?: Record<string, InertiaOnceProp>
  clearHistory?: true
  encryptHistory?: true
  flash?: Record<string, unknown>
  preserveFragment?: true
}

export interface InertiaResponse extends Responsable {
  with(key: string | Record<string, unknown>, value?: unknown): this
  withViewData(key: string | Record<string, unknown>, value?: unknown): this
  rootView(view: string): this
  /** Flash data for the next page (page.flash), stored in the session. */
  flash(key: string | Record<string, unknown>, value?: unknown): this
}

export type PropCallback<T = unknown> = () => T | Promise<T>

/** The SSR result spliced into the root view: the `head` tags and the rendered `body`. */
export interface InertiaSsrResponse {
  head: string
  body: string
}

/** Sends a page to the SSR server. Resolves to undefined when SSR is off, unreachable or failing. */
export interface InertiaSsrGateway {
  dispatch(page: InertiaPage): Promise<InertiaSsrResponse | undefined>
}
export const InertiaSsrGateway = token<InertiaSsrGateway>('Inertia.SsrGateway')

export interface InertiaFactory {
  render(component: string, props?: Record<string, unknown>): InertiaResponse
  share(key: string | Record<string, unknown>, value?: unknown): void
  /** A shared once prop: sent on the first visit, then kept by the client. */
  shareOnce(key: string, callback: PropCallback): void
  getShared(key?: string): unknown
  flushShared(): void
  version(version: string | null | (() => string | null | Promise<string | null>)): void
  getVersion(): Promise<string>
  setRootView(view: string): void
  /** Only evaluated on partial reloads that ask for it. */
  optional<T>(callback: PropCallback<T>): unknown
  /** Loaded in a follow-up request after the first render. */
  defer<T>(callback: PropCallback<T>, group?: string): unknown
  /** Always included, even in partial reloads. */
  always<T>(value: T | PropCallback<T>): unknown
  /** Appended to the existing client-side value instead of replacing it. */
  merge<T>(value: T | PropCallback<T>): unknown
  /** Deep-merged with the existing client-side value. */
  deepMerge<T>(value: T | PropCallback<T>): unknown
  /** Resolved once, then remembered by the client. */
  once<T>(callback: PropCallback<T>): unknown
  /** Infinite scroll over a paginator: merged page by page, with scroll metadata. */
  scroll<T>(value: T | PropCallback<T>, wrapper?: string): unknown
  /** Flash data for the next page (page.flash), stored in the session. */
  flash(key: string | Record<string, unknown>, value?: unknown): this
  encryptHistory(encrypt?: boolean): void
  /** The next page tells the client to clear its encrypted history. */
  clearHistory(): void
  /** The next page keeps the URL fragment of the request that redirected to it. */
  preserveFragment(): void
  /** 409 + X-Inertia-Location for Inertia requests, a plain 302 otherwise. */
  location(url: string): Response
  /** Redirect back (Inertia.flash('saved', true).back()). */
  back(fallback?: string, status?: number): RedirectResponse
}
export const InertiaFactory = token<InertiaFactory>('Inertia.Factory')
