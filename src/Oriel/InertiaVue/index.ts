// The official Vue adapter, unchanged: createInertiaApp, Link, Head, useForm, Form, Deferred, WhenVisible, router, …
// (@inertiajs/vite recognises createInertiaApp imported from here through @orieljs/vite).
// Precognition (useForm(...).withPrecognition(), validate()) is exported with it but not supported yet: Oriel has no Precognition middleware.
import type { SharedProps } from '@orieljs/inertia-client'
export * from '@inertiajs/vue3'
// Local exports shadow the star export: usePage is the typed one.
export { usePage } from './usePage'
// The shared Oriel client API. Not createForm: @inertiajs/vue3 exports its own (the <Form> helper).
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

/**
 * `$page` in templates (and the official types that read @inertiajs/core's InertiaConfig) get the shared props
 * `oriel inertia:types` generates. An app that declares InertiaConfig's sharedPageProps itself gets a conflict error:
 * the generated types replace that declaration.
 */
declare module '@inertiajs/core' {
  interface InertiaConfig {
    sharedPageProps: SharedProps
  }
}
