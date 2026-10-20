export { router } from '@inertiajs/core'
export {
  currentRoute,
  hasRoute,
  isCurrentRoute,
  route,
  RouteError,
  type ErrorBags,
  type Errors,
  type PageName,
  type PageProps,
  type Pages,
  type RouteList,
  type RouteName,
  type SharedProps,
  type TypedPage,
} from '@orieljs/inertia-client'
export { usePage } from './usePage'
export { App, type InertiaAppProps, type LayoutComponent, type PageComponent, type PageModule, type PageResolver, type ResolvedPage } from './App'
export { createInertiaApp, type CreateInertiaAppOptions, type InertiaApp, type RenderPage, type SetupOptions } from './createInertiaApp'
export { Link, type LinkProps } from './Link'
export { useForm, type SolidForm } from './useForm'
export { Deferred, type DeferredProps } from './Deferred'
export { WhenVisible, type WhenVisibleProps } from './WhenVisible'
export { Head, type HeadProps } from './Head'
export { usePoll, type SolidPoll } from './usePoll'
export { usePrefetch, type SolidPrefetch } from './usePrefetch'
export { useRemember } from './useRemember'
export { InfiniteScroll, type InfiniteScrollProps } from './InfiniteScroll'
export { Form, type FormProps, type FormSlot } from './Form'
export type { InfiniteScrollActionSlotProps, InfiniteScrollRef, InfiniteScrollSlotProps } from '@inertiajs/core'
