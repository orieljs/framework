/**
 * The Oriel React adapter: the official @inertiajs/react (createInertiaApp, Link, useForm, Head, Deferred, WhenVisible,
 * InfiniteScroll, Form, router, …) with Oriel's typed client helpers. Precognition (`useForm('post', url,
 * data).validate('title')`, `<Form>`'s validate()) asks routes that have the `precognitive` middleware.
 */
export * from '@inertiajs/react'
// Shadows the official usePage (an explicit export wins over `export *`).
export { usePage } from './usePage'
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
