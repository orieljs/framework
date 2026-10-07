export { router } from '@inertiajs/core'
export type { Errors as InertiaErrors, Method, Page, Progress, VisitOptions } from '@inertiajs/core'
export type { ErrorBags, Errors, PageName, PageProps, Pages, SharedProps, SharedPropsRegistry, TypedPage } from './types'
export {
  currentRoute,
  defineRoutes,
  hasRoute,
  isCurrentRoute,
  route,
  RouteError,
  type RouteArguments,
  type RouteDefinition,
  type RouteList,
  type RouteName,
  type RouteParameter,
  type RouteParameters,
  type RouteTable,
} from './routes'
export { createForm, type FormHelper, type FormKey, type FormState, type FormSubmitOptions, type FormValue } from './form'
export type { AdapterForm, LinkProps, LinkVisitOptions, OrielClientApi, UsePage } from './adapter'
