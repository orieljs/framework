import { Collection } from '@orieljs/collections'
import type { EloquentCollection } from '../Eloquent/Collection'
import type { Model } from '../Eloquent/Model'

/** What a paginator's getCollection() holds: the models' Eloquent collection, else a Collection. */
export type PageCollection<T> = [T] extends [Model] ? EloquentCollection<T> : Collection<T>

export interface PaginatorOptions {
  /** The base URL of the page links (default: the current request's URL, or '/'). */
  path?: string
  /** Extra query string values added to every link. */
  query?: Record<string, unknown>
  fragment?: string
  pageName?: string
}

/** Laravel's Arr::query(): nested values become key[0]=…, encoded as RFC 3986. */
export function buildQuery(values: Record<string, unknown>, prefix?: string): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(values)) {
    const name = prefix === undefined ? key : `${prefix}[${key}]`
    if (value === undefined || value === null) continue
    if (typeof value === 'object') {
      const nested = buildQuery(value as Record<string, unknown>, name)
      if (nested) parts.push(nested)
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`)
    }
  }
  return parts.join('&')
}

/** Models, as far as a paginator can tell without importing Model (Eloquent imports the paginators). */
const isModelLike = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && typeof (value as { getKey?: unknown }).getKey === 'function' && typeof (value as { getAttributes?: unknown }).getAttributes === 'function'

const isArrayable = (value: unknown): value is { toArray(): unknown } =>
  typeof value === 'object' && value !== null && typeof (value as { toArray?: unknown }).toArray === 'function'

/**
 * Shared paginator state and URL building (Laravel's AbstractPaginator).
 * The static resolvers read the current request; DatabaseServiceProvider points them at HttpRequest.
 */
export abstract class AbstractPaginator<T> implements Iterable<T> {
  static currentPathResolver: () => string = () => '/'
  static currentPageResolver: (pageName: string) => number = () => 1
  static queryStringResolver: () => Record<string, unknown> = () => ({})
  static currentCursorResolver: (cursorName: string) => unknown = () => undefined

  static resolveCurrentPath(): string {
    return AbstractPaginator.currentPathResolver()
  }

  static resolveCurrentPage(pageName = 'page'): number {
    const page = AbstractPaginator.currentPageResolver(pageName)
    return Number.isInteger(page) && page >= 1 ? page : 1
  }

  /** Restores the defaults (page 1, path '/'). Used by tests and when the provider is torn down. */
  static resetResolvers(): void {
    AbstractPaginator.currentPathResolver = () => '/'
    AbstractPaginator.currentPageResolver = () => 1
    AbstractPaginator.queryStringResolver = () => ({})
    AbstractPaginator.currentCursorResolver = () => undefined
  }

  protected collection: Collection<T>
  protected pathValue: string
  protected queryValues: Record<string, unknown>
  protected fragmentValue: string | undefined
  protected pageName: string
  /** The resolved page number: page-based paginators pass it in; cursor pagination never reads it. */
  protected readonly currentPageValue: number
  onEachSideCount = 3

  protected constructor(
    items: Iterable<T>,
    protected readonly perPageValue: number,
    options: PaginatorOptions,
    currentPage?: number,
  ) {
    // An Eloquent query hands over its models' collection, kept as it is (slice() and reverse() keep its class).
    this.collection = items instanceof Collection ? (items as Collection<T>) : new Collection(items)
    const path = options.path ?? AbstractPaginator.resolveCurrentPath()
    this.pathValue = path !== '/' ? path.replace(/\/+$/, '') : path
    this.queryValues = { ...(options.query ?? {}) }
    this.fragmentValue = options.fragment
    this.pageName = options.pageName ?? 'page'
    this.currentPageValue = currentPage !== undefined && Number.isInteger(currentPage) && currentPage >= 1
      ? currentPage
      : AbstractPaginator.resolveCurrentPage(this.pageName)
  }

  currentPage(): number {
    return this.currentPageValue
  }

  /** The 1-based position of the first item on this page, or null when the page is empty. */
  firstItem(): number | null {
    return this.count() > 0 ? (this.currentPageValue - 1) * this.perPageValue + 1 : null
  }

  lastItem(): number | null {
    const first = this.firstItem()
    return first === null ? null : first + this.count() - 1
  }

  onFirstPage(): boolean {
    return this.currentPageValue <= 1
  }

  previousPageUrl(): string | null {
    return this.currentPageValue > 1 ? this.url(this.currentPageValue - 1) : null
  }

  /** The URL for a page number: path?query&page=n#fragment. */
  url(page: number): string {
    const parameters = { ...this.queryValues, [this.pageName]: Math.max(1, page) }
    return this.pathValue + (this.pathValue.includes('?') ? '&' : '?') + buildQuery(parameters) + this.buildFragment()
  }

  protected buildFragment(): string {
    return this.fragmentValue ? `#${this.fragmentValue}` : ''
  }

  path(): string {
    return this.pathValue
  }

  withPath(path: string): this {
    this.pathValue = path
    return this
  }

  setPath(path: string): this {
    return this.withPath(path)
  }

  /** Adds values to every link's query string. */
  appends(key: string | Record<string, unknown>, value?: unknown): this {
    if (typeof key === 'string') this.queryValues[key] = value
    else Object.assign(this.queryValues, key)
    return this
  }

  /** Keeps the current request's query string on every link. */
  withQueryString(): this {
    return this.appends(AbstractPaginator.queryStringResolver())
  }

  fragment(fragment: string): this {
    this.fragmentValue = fragment
    return this
  }

  getPageName(): string {
    return this.pageName
  }

  setPageName(name: string): this {
    this.pageName = name
    return this
  }

  onEachSide(count: number): this {
    this.onEachSideCount = count
    return this
  }

  /** The items on this page, as an array (Laravel's items()). */
  items(): T[] {
    return this.collection.all()
  }

  /** The items on this page: an Eloquent query's in its models' Eloquent collection, as Laravel's. */
  getCollection(): PageCollection<T> {
    return this.collection as PageCollection<T>
  }

  setCollection(items: Collection<T>): this {
    this.collection = items
    return this
  }

  /**
   * Transforms each item in place, typically for serialization, and returns this paginator typed with the new items:
   * `posts.through((post) => ({ id: post.id }))`. Each paginator narrows the return type to its own class.
   */
  through<U>(callback: (item: T, index: number) => U): AbstractPaginator<U> {
    // As Laravel's Eloquent map(): models stay in their Eloquent collection, anything else goes in a plain one.
    const mapped = this.collection.all().map(callback)
    const eloquent = typeof (this.collection as { modelKeys?: unknown }).modelKeys === 'function' && mapped.every(isModelLike)
    this.collection = (eloquent ? new (this.collection.constructor as new (items: U[]) => Collection<U>)(mapped) : new Collection(mapped)) as unknown as Collection<T>
    return this as unknown as AbstractPaginator<U>
  }

  perPage(): number {
    return this.perPageValue
  }

  count(): number {
    return this.collection.count()
  }

  isEmpty(): boolean {
    return this.collection.isEmpty()
  }

  isNotEmpty(): boolean {
    return !this.collection.isEmpty()
  }

  [Symbol.iterator](): Iterator<T> {
    return this.collection[Symbol.iterator]()
  }

  protected itemsToArray(): unknown[] {
    return this.collection.all().map((item) => (isArrayable(item) ? item.toArray() : item))
  }

  abstract toArray(): Record<string, unknown>

  toJSON(): Record<string, unknown> {
    return this.toArray()
  }

  toJson(): string {
    return JSON.stringify(this.toArray())
  }
}
