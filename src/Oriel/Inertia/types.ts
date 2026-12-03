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

/** A model's generated column types (types/models.d.ts declares `$attributes`), or never for anything else. */
type ModelColumns<T> = T extends { $attributes?: infer A } ? (unknown extends A ? never : NonNullable<A>) : never

/** A name list a model's generated types declare (`$hidden`, `$visible`, `$appends`, `$accessors`), or never. */
type NameList<T, K extends '$hidden' | '$visible' | '$appends' | '$accessors'> = T extends { readonly [P in K]?: infer N } ? (unknown extends N ? never : Extract<NonNullable<N>, string>) : never

/** What with() or load() loaded on the model (Database's WithLoaded keeps it in the phantom `$loaded`). */
type Loaded<T> = T extends { readonly $loaded?: infer L } ? (unknown extends L ? Record<never, never> : NonNullable<L>) : Record<never, never>

type IsUpper<C extends string> = C extends Lowercase<C> ? false : true
type IsLower<C extends string> = C extends Uppercase<C> ? false : true
type IsDigit<C extends string> = C extends `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` ? true : false

/**
 * Whether `Head` starts a word, as Str.snake()'s words() reads it: a capital after a lower-case letter or a digit, or
 * after a capital when a lower-case letter follows it (`PDFFile` → `pdf_file`).
 */
type StartsWord<Prev extends string, Head extends string, Rest extends string> =
  IsUpper<Head> extends true
    ? Prev extends ''
      ? false
      : IsLower<Prev> extends true
        ? true
        : IsDigit<Prev> extends true
          ? true
          : Rest extends `${infer Next}${string}`
            ? IsLower<Next>
            : false
    : false

/** 'coAuthor' → 'co_author', 'latestPDF' → 'latest_pdf': a loaded relation's key in toJSON(), as Str.snake() writes it. */
type SnakeCase<S extends string, Prev extends string = ''> = S extends `${infer Head}${infer Rest}`
  ? `${StartsWord<Prev, Head, Rest> extends true ? '_' : ''}${Lowercase<Head>}${SnakeCase<Rest, Head>}`
  : ''

/** The columns a `name:cols` load picked, or all of them. */
type PickedColumns<T> = Loaded<T> extends { $columns: infer C } ? Pick<ModelColumns<T>, Extract<C, keyof ModelColumns<T>>> : ModelColumns<T>

/** The picked columns' values: a column with an accessor (`$accessors`) typed as the accessor returns, as toJSON() gives it. */
type ColumnValues<T> = { [K in keyof PickedColumns<T>]: K extends NameList<T, '$accessors'> & keyof T ? T[K] : PickedColumns<T>[K] }

/** A relation's value with what was loaded below it: a model (or null), or a list of them. */
type LoadedValue<V, Below> = V extends { all(): Array<infer R> } ? Array<R & { readonly $loaded?: Below }> : V extends object ? V & { readonly $loaded?: Below } : V

/** The loaded relations, under their snake_case keys. */
type LoadedRelations<T> = {
  [K in Exclude<keyof Loaded<T>, '$columns'> & string as SnakeCase<K>]: K extends keyof T
    ? T[K] extends () => { getResults(): Promise<infer V> }
      ? LoadedValue<V, Loaded<T>[K]>
      : never
    : never
}

/** The appends, typed by their accessors. */
type Appended<T> = { [K in Extract<NameList<T, '$appends'>, keyof T>]: T[K] }

/** Only the keys `visible` names, when it names any. */
type OnlyVisible<T, S> = [NameList<T, '$visible'>] extends [never] ? S : Pick<S, Extract<keyof S, NameList<T, '$visible'>>>

/**
 * A model with generated types as toJSON() gives it: its columns (those a `name:cols` load picked), its appends and
 * its loaded relations, then only what `visible` names (when it names any), then without what `hidden` names.
 */
type ModelShape<T> = Omit<OnlyVisible<T, ColumnValues<T> & Appended<T> & LoadedRelations<T>>, NameList<T, '$hidden'>>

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
                  : T extends { toResponseBody(request?: never): infer B }
                    ? Serialized<B>
                    : T extends { toJSON(): infer J }
                    ? [ModelColumns<T>] extends [never]
                      ? Serialized<J>
                      : SerializedObject<ModelShape<T>>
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
