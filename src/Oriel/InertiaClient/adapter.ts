import type { Method, RequestPayload, VisitOptions } from '@inertiajs/core'
import type { FormHelper } from './form'
import type { RouteName, RouteArguments } from './routes'
import type { PageName, TypedPage } from './types'

/**
 * The Oriel client contract: what every adapter package (@orieljs/inertia-react, -vue, -svelte, -solid,
 * -angular) exports, in its framework's idiom. The shared conformance suite checks the behaviour.
 *
 * - createInertiaApp(options): mounts the app on the element with id `options.id ?? 'app'` from the page
 *   script (`<script data-page="app" type="application/json">`); React/Vue/Svelte re-export the official one.
 * - Link: a component (Angular: the `oLink` directive) taking LinkProps.
 * - useForm(data) (Solid: signals over createForm(); Angular: a signals-based service): the FormHelper API.
 * - usePage<N>(): the current page as TypedPage<N>, reactive in the framework's way.
 * - router, route, hasRoute, currentRoute, isCurrentRoute: re-exported from @orieljs/inertia-client.
 * - Head, Deferred, WhenVisible and InfiniteScroll where the official adapter has them.
 */
export interface LinkProps {
  /** A URL, or the result of route(). */
  href: string
  method?: Method
  data?: RequestPayload
  replace?: boolean
  /** As Inertia's visits: a boolean, 'errors' (only when the response has errors) or a function of the new page. */
  preserveScroll?: VisitOptions['preserveScroll']
  preserveState?: VisitOptions['preserveState']
  only?: string[]
  except?: string[]
  headers?: Record<string, string>
  /** Render as another element (a button for non-GET links). */
  as?: string
  prefetch?: boolean | 'hover' | 'click' | 'mount'
}

/** The functions every adapter re-exports, typed the same everywhere. */
export interface OrielClientApi {
  route<N extends RouteName>(name: N, ...args: RouteArguments<N>): string
  hasRoute(name: string): boolean
  currentRoute(): string | undefined
  isCurrentRoute(...patterns: string[]): boolean
}

/** What an adapter's useForm returns (the official useForm types satisfy it for the fields used here). */
export type AdapterForm<T extends object> = Pick<
  FormHelper<T>,
  'data' | 'errors' | 'hasErrors' | 'processing' | 'isDirty' | 'wasSuccessful' | 'recentlySuccessful' | 'setData' | 'reset' | 'clearErrors' | 'setError' | 'submit' | 'get' | 'post' | 'put' | 'patch' | 'delete' | 'cancel' | 'transform'
>

/** usePage() in every adapter. */
export type UsePage = <N extends PageName = PageName>() => TypedPage<N>

/** Visit options a Link forwards to router.visit(). */
export type LinkVisitOptions = Pick<VisitOptions, 'method' | 'data' | 'replace' | 'preserveScroll' | 'preserveState' | 'only' | 'except' | 'headers'>
