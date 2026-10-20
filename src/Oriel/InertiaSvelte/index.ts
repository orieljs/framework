/**
 * The Svelte 5 adapter: the official @inertiajs/svelte (createInertiaApp, Link, useForm, Form, Deferred, WhenVisible,
 * InfiniteScroll, usePoll, usePrefetch, useRemember, useHttp, router, …) plus Oriel's typed page and route helpers.
 * Svelte has no Head component: use <svelte:head>. Precognition (useForm('post', url, data).validate('title')) asks
 * routes that have the `precognitive` middleware.
 */
import { page as inertiaPage, usePage as inertiaUsePage } from '@inertiajs/svelte'
import type { PageName, TypedPage } from '@orieljs/inertia-client'

export * from '@inertiajs/svelte'

/** The current page (a reactive $state object), with its props typed for `N`: usePage<'Posts/Show'>(). */
export function usePage<N extends PageName = PageName>(): TypedPage<N> {
  return inertiaUsePage() as unknown as TypedPage<N>
}

/** The current page (a reactive $state object): `page.props.auth`, `page.url`, `page.flash` in markup. */
export const page: TypedPage = inertiaPage as unknown as TypedPage

export { currentRoute, hasRoute, isCurrentRoute, route, RouteError } from '@orieljs/inertia-client'
export type {
  ErrorBags,
  Errors,
  LinkProps,
  PageName,
  PageProps,
  Pages,
  RouteList,
  RouteName,
  SharedProps,
  TypedPage,
} from '@orieljs/inertia-client'
