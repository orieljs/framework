/**
 * The typed surface every Oriel adapter shares. `oriel inertia:types` augments Pages and SharedProps
 * (resources/js/oriel/pages.d.ts); `oriel route:types` augments RouteList (resources/js/oriel/routes.ts).
 */

/** Page component name → its props. Augmented by the generated page types. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Pages {}

/** Augmented by the generated page types: `shared` is the resolved HandleInertiaRequests.share() result. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SharedPropsRegistry {}

/** Props shared with every page (HandleInertiaRequests.share()). */
export type SharedProps = SharedPropsRegistry extends { shared: infer S } ? S : Record<never, never>

/** A page name: the generated ones, or any string before types are generated. */
export type PageName = [keyof Pages] extends [never] ? string : Extract<keyof Pages, string>

/** Validation errors: field → message (or messages, with withAllErrors). */
export type Errors = Record<string, string | string[]>
/** Errors under a named bag (useForm({ errorBag })) or several bags. */
export type ErrorBags = Record<string, Errors>

type Simplify<T> = { [K in keyof T]: T[K] } & {}

/** The props a page receives: shared props, its own props and the validation errors. */
export type PageProps<N extends PageName = PageName> = Simplify<
  Omit<SharedProps, 'errors'> & (N extends keyof Pages ? Omit<Pages[N], 'errors'> : Record<string, unknown>) & { errors: Errors & ErrorBags }
>

/** The page object with typed props (usePage<'Posts/Index'>()). */
export interface TypedPage<N extends PageName = PageName> {
  component: N
  props: PageProps<N>
  url: string
  version: string | null
  flash: Record<string, unknown>
}
