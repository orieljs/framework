import type { PropCallback } from '@orieljs/contracts'
import { MergeableProp, Prop, type PropValue } from './Prop'

/** Sent on every response, even partial reloads that didn't ask for it (Inertia::always). */
export class AlwaysProp<T = unknown> extends Prop<T> {
  readonly kind = 'always' as const
  override isAlways(): boolean {
    return true
  }
}

/** Only evaluated on partial reloads that ask for it (Inertia::optional). */
export class OptionalProp<T = unknown> extends Prop<T> {
  readonly kind = 'optional' as const
  constructor(callback: PropCallback<T>) {
    super(callback)
  }

  override ignoresFirstLoad(): boolean {
    return true
  }

  override isOnceable(): boolean {
    return true
  }
}

/** Loaded by the client in a follow-up request, grouped (Inertia::defer). */
export class DeferProp<T = unknown> extends MergeableProp<T> {
  readonly kind = 'defer' as const
  readonly #rescue: boolean

  constructor(callback: PropCallback<T>, group?: string, options: { rescue?: boolean } = {}) {
    super(callback)
    this.deferred = true
    this.deferGroup = group
    this.#rescue = options.rescue ?? false
  }

  override ignoresFirstLoad(): boolean {
    return true
  }

  override isDeferrable(): boolean {
    return true
  }

  override isOnceable(): boolean {
    return true
  }

  override shouldRescue(): boolean {
    return this.#rescue
  }
}

/** Merged with the client's current value on partial reloads (Inertia::merge / Inertia::deepMerge). */
export class MergeProp<T = unknown> extends MergeableProp<T> {
  readonly kind = 'merge' as const
  constructor(value: PropValue<T>) {
    super(value)
    this.mergeState.merge = true
  }

  override isOnceable(): boolean {
    return true
  }
}

/** Resolved once, then kept by the client until it expires (Inertia::once). */
export class OnceProp<T = unknown> extends Prop<T> {
  readonly kind = 'once' as const
  constructor(callback: PropCallback<T>) {
    super(callback)
    this.onceState.once = true
  }

  override isOnceable(): boolean {
    return true
  }
}

/** Page metadata for infinite scroll (Laravel's ProvidesScrollMetadata). */
export interface ScrollMetadata {
  pageName: string
  previousPage: string | number | null
  nextPage: string | number | null
  currentPage: string | number | null
}

type MetadataResolver = (value: unknown) => ScrollMetadata

interface PagedPaginator {
  getPageName(): string
  currentPage(): number
  hasMorePages(): boolean
}

interface CursorPaged {
  getCursorName(): string
  cursor(): { encode(): string } | undefined
  previousCursor(): { encode(): string } | undefined
  nextCursor(): { encode(): string } | undefined
}

const isCursorPaginator = (value: unknown): value is CursorPaged =>
  typeof value === 'object' && value !== null && typeof (value as CursorPaged).getCursorName === 'function'

const isPagedPaginator = (value: unknown): value is PagedPaginator =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PagedPaginator).getPageName === 'function' &&
  typeof (value as PagedPaginator).currentPage === 'function' &&
  typeof (value as PagedPaginator).hasMorePages === 'function'

/** Laravel's ScrollMetadata::fromPaginator for the Database paginators (matched by shape). */
export function scrollMetadataFrom(value: unknown): ScrollMetadata {
  if (isCursorPaginator(value)) {
    const current = value.cursor()
    return {
      pageName: value.getCursorName(),
      previousPage: value.previousCursor()?.encode() ?? null,
      nextPage: value.nextCursor()?.encode() ?? null,
      currentPage: current === undefined ? 1 : current.encode(),
    }
  }
  if (isPagedPaginator(value)) {
    const current = value.currentPage()
    return {
      pageName: value.getPageName(),
      previousPage: current > 1 ? current - 1 : null,
      nextPage: value.hasMorePages() ? current + 1 : null,
      currentPage: current,
    }
  }
  throw new TypeError('The given value is not a paginator. Pass a metadata callback to Inertia.scroll().')
}

/** A paginated prop the client merges page by page (Inertia::scroll). */
export class ScrollProp<T = unknown> extends MergeableProp<T> {
  readonly kind = 'scroll' as const
  #resolved: { value: unknown } | undefined

  constructor(
    value: PropValue<T>,
    readonly wrapper = 'data',
    private readonly metadataResolver?: MetadataResolver,
  ) {
    super(value)
    this.mergeState.merge = true
  }

  override isDeferrable(): boolean {
    return true
  }

  /** Load the prop after the first render, like a deferred prop. */
  defer(group?: string): this {
    this.deferred = true
    this.deferGroup = group
    return this
  }

  /** 'prepend' from the X-Inertia-Infinite-Scroll-Merge-Intent header prepends the wrapper; anything else appends. */
  configureMergeIntent(intent: string | undefined): this {
    return intent === 'prepend' ? this.prepend(this.wrapper) : this.append(this.wrapper)
  }

  /** Resolves once and caches, because both the value and its metadata need it. */
  override async resolve(): Promise<unknown> {
    this.#resolved ??= { value: await super.resolve() }
    return this.#resolved.value
  }

  async metadata(): Promise<ScrollMetadata> {
    const value = await this.resolve()
    return this.metadataResolver === undefined ? scrollMetadataFrom(value) : this.metadataResolver(value)
  }
}

export const isProp = (value: unknown): value is Prop => value instanceof Prop
