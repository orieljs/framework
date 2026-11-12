/**
 * Types that turn what a controller passes to inertia() into what the page receives: prop types unwrapped,
 * callbacks resolved, models, paginators and dates serialized the way JSON.stringify(toJSON()) does.
 * The generated page-prop types (resources/js/oriel/pages.d.ts) are built from these.
 */

/** Deferred and optional props are missing on the first load, so they are optional keys. */
interface MaybeMissingProp {
  readonly kind: 'defer' | 'optional'
}

/** The value inside an Inertia prop type, or the value itself. */
type Unwrap<V> = V extends { readonly kind: string; readonly __value?: infer T } ? T : V

type Simplify<T> = { [K in keyof T]: T[K] } & {}

/** Keys that may be absent: deferred/optional props and values that can be undefined (JSON drops them). */
type OptionalKeys<T> = {
  [K in keyof T]-?: T[K] extends MaybeMissingProp ? K : undefined extends T[K] ? K : never
}[keyof T]

export interface LengthAwarePage<T> {
  current_page: number
  data: T[]
  first_page_url: string
  from: number | null
  last_page: number
  last_page_url: string
  links: Array<{ url: string | null; label: string; active: boolean }>
  next_page_url: string | null
  path: string
  per_page: number
  prev_page_url: string | null
  to: number | null
  total: number
}

export interface SimplePage<T> {
  current_page: number
  current_page_url: string
  data: T[]
  first_page_url: string
  from: number | null
  next_page_url: string | null
  path: string
  per_page: number
  prev_page_url: string | null
  to: number | null
}

export interface CursorPage<T> {
  data: T[]
  path: string
  per_page: number
  next_cursor: string | null
  next_page_url: string | null
  prev_cursor: string | null
  prev_page_url: string | null
}

/** An object after serialization: keys typed one by one, optional where the value may be missing. */
export type SerializedObject<T> = Simplify<
  { [K in Exclude<keyof T, OptionalKeys<T>> as K extends string ? K : never]: Serialized<Unwrap<T[K]>> } & {
    [K in OptionalKeys<T> as K extends string ? K : never]?: Serialized<Exclude<Unwrap<T[K]>, undefined>>
  }
>

/**
 * A model's generated column types (types/models.d.ts declares `$attributes`) without its hidden ones (`$hidden`, which
 * toJSON() leaves out), or never for anything else.
 */
type ModelAttributes<T> = T extends { $attributes?: infer A } ? (unknown extends A ? never : Omit<NonNullable<A>, ModelHidden<T>>) : never

/** The names of a model's hidden columns, from types/models.d.ts. */
type ModelHidden<T> = T extends { $hidden?: infer H } ? (unknown extends H ? never : Extract<NonNullable<H>, string>) : never

/** What a prop value looks like on the page. */
export type Serialized<T> = T extends string | number | boolean | null
  ? T
  : T extends undefined | symbol | bigint
    ? never
    : T extends Date
      ? string
      : T extends { readonly kind: string; readonly __value?: infer V }
        ? Serialized<V>
        : T extends (...args: never[]) => infer R
          ? Serialized<Awaited<R>>
          : T extends PromiseLike<infer R>
            ? Serialized<R>
            : T extends { items(): Array<infer I>; total(): number; lastPage(): number }
              ? LengthAwarePage<Serialized<I>>
              : T extends { items(): Array<infer I>; getCursorName(): string }
                ? CursorPage<Serialized<I>>
                : T extends { items(): Array<infer I>; getPageName(): string }
                  ? SimplePage<Serialized<I>>
                  : T extends { toJSON(): infer J }
                    ? ModelAttributes<T> extends never
                      ? Serialized<J>
                      : SerializedObject<ModelAttributes<T>>
                    : T extends ReadonlyArray<infer I>
                      ? Array<Serialized<I>>
                      : T extends object
                        ? SerializedObject<T>
                        : unknown

/** The props of component `C` from a controller method's return type `R` (a union when it returns several). */
export type PagePropsFrom<R, C extends string> =
  Awaited<R> extends infer Result
    ? Result extends { readonly component: C; readonly __props?: infer P }
      ? SerializedObject<P>
      : never
    : never

/** The shared props of the app's HandleInertiaRequests middleware (the resolved share() result). */
export type SharedPropsFrom<M> = M extends { share(...args: never[]): infer R } ? SerializedObject<Awaited<R>> : Record<never, never>
