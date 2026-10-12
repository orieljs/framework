import { Collection } from '@orieljs/collections'
import { LogicError } from '../errors'
import { AbstractPaginator, buildQuery, type PaginatorOptions } from './AbstractPaginator'

/** A position in a cursor-paginated result: the ordered columns' values of an edge item, plus the direction. */
export class Cursor {
  constructor(
    protected readonly parameters: Record<string, unknown>,
    protected readonly pointsToNext = true,
  ) {}

  parameter(name: string): unknown {
    if (!Object.hasOwn(this.parameters, name)) throw new LogicError(`Unable to find parameter [${name}] in pagination item.`)
    return this.parameters[name]
  }

  pointsToNextItems(): boolean {
    return this.pointsToNext
  }

  pointsToPreviousItems(): boolean {
    return !this.pointsToNext
  }

  toArray(): Record<string, unknown> {
    return { ...this.parameters, _pointsToNextItems: this.pointsToNext }
  }

  /** URL-safe base64 of the JSON parameters (Laravel's format). */
  encode(): string {
    return Buffer.from(JSON.stringify(this.toArray())).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  /** Decodes a cursor from the query string. Anything malformed gives undefined (the first page). */
  static fromEncoded(encoded: unknown): Cursor | undefined {
    if (typeof encoded !== 'string' || encoded === '') return undefined
    try {
      const json: unknown = JSON.parse(Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
      if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined
      const { _pointsToNextItems: pointsToNext, ...parameters } = json as Record<string, unknown>
      if (typeof pointsToNext !== 'boolean') return undefined
      return new Cursor(parameters, pointsToNext)
    } catch {
      return undefined
    }
  }
}

export interface CursorPaginatorOptions extends Omit<PaginatorOptions, 'pageName'> {
  cursorName?: string
  /** The ordered columns whose values make up each cursor. */
  parameters: string[]
}

/** The value of `column` on a row or a model (a model's raw stored value, so it binds exactly as stored). */
function valueOf(item: unknown, column: string): unknown {
  const key = column.includes('.') ? column.slice(column.lastIndexOf('.') + 1) : column
  const source = item as { getAttributes?: () => Record<string, unknown> } & Record<string, unknown>
  const values = typeof source.getAttributes === 'function' ? source.getAttributes() : source
  if (Object.hasOwn(values, column)) return values[column]
  if (Object.hasOwn(values, key)) return values[key]
  throw new LogicError(`Unable to find parameter [${column}] in pagination item.`)
}

/**
 * cursorPaginate(): "next"/"previous" by the ordered columns' values instead of an offset, so it stays fast and
 * stable on large, changing tables (Laravel's CursorPaginator). JSON: data, path, per_page, next_cursor,
 * next_page_url, prev_cursor, prev_page_url.
 */
export class CursorPaginator<T> extends AbstractPaginator<T> {
  protected readonly hasMore: boolean
  protected readonly cursorName: string
  protected readonly parameters: string[]

  constructor(
    items: Iterable<T>,
    perPage: number,
    protected readonly cursorValue: Cursor | undefined,
    options: CursorPaginatorOptions,
  ) {
    super(items, perPage, options)
    this.cursorName = options.cursorName ?? 'cursor'
    this.parameters = options.parameters
    this.hasMore = this.collection.count() > perPage
    this.collection = this.collection.slice(0, perPage)
    // Previous pages are fetched in reverse order; flip them back.
    if (cursorValue?.pointsToPreviousItems()) this.collection = new Collection(this.collection.all().reverse())
  }

  /** The cursor in the current request's query string (?cursor=…), if any. */
  static resolveCurrentCursor(cursorName = 'cursor'): Cursor | undefined {
    return Cursor.fromEncoded(AbstractPaginator.currentCursorResolver(cursorName))
  }

  cursor(): Cursor | undefined {
    return this.cursorValue
  }

  getCursorName(): string {
    return this.cursorName
  }

  override through<U>(callback: (item: T, index: number) => U): CursorPaginator<U> {
    return super.through(callback) as CursorPaginator<U>
  }

  hasMorePages(): boolean {
    return (this.cursorValue === undefined && this.hasMore) ||
      (this.cursorValue !== undefined && this.cursorValue.pointsToNextItems() && this.hasMore) ||
      (this.cursorValue !== undefined && this.cursorValue.pointsToPreviousItems())
  }

  override onFirstPage(): boolean {
    return this.cursorValue === undefined || (this.cursorValue.pointsToPreviousItems() && !this.hasMore)
  }

  nextCursor(): Cursor | undefined {
    if ((this.cursorValue === undefined || this.cursorValue.pointsToNextItems()) && !this.hasMore) return undefined
    const last = this.collection.last()
    return last === undefined ? undefined : this.cursorFor(last, true)
  }

  previousCursor(): Cursor | undefined {
    if (this.onFirstPage()) return undefined
    const first = this.collection.first()
    return first === undefined ? undefined : this.cursorFor(first, false)
  }

  nextPageUrl(): string | null {
    const cursor = this.nextCursor()
    return cursor ? this.url(cursor) : null
  }

  override previousPageUrl(): string | null {
    const cursor = this.previousCursor()
    return cursor ? this.url(cursor) : null
  }

  /** The URL for a cursor: path?query&cursor=…#fragment. */
  override url(cursor: Cursor | number): string {
    const value = typeof cursor === 'number' ? undefined : cursor.encode()
    const parameters = { ...this.queryValues, [this.cursorName]: value }
    return this.pathValue + (this.pathValue.includes('?') ? '&' : '?') + buildQuery(parameters) + this.buildFragment()
  }

  protected cursorFor(item: T, pointsToNext: boolean): Cursor {
    return new Cursor(Object.fromEntries(this.parameters.map((column) => [column, valueOf(item, column)])), pointsToNext)
  }

  toArray(): Record<string, unknown> {
    return {
      data: this.itemsToArray(),
      path: this.path(),
      per_page: this.perPageValue,
      next_cursor: this.nextCursor()?.encode() ?? null,
      next_page_url: this.nextPageUrl(),
      prev_cursor: this.previousCursor()?.encode() ?? null,
      prev_page_url: this.previousPageUrl(),
    }
  }
}
