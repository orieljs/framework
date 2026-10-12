import { AbstractPaginator, type PaginatorOptions } from './AbstractPaginator'

/**
 * simplePaginate(): no total, only "is there a next page". The query fetches perPage + 1 rows; the extra row only
 * sets hasMorePages() (Laravel's Paginator).
 */
export class Paginator<T> extends AbstractPaginator<T> {
  protected readonly hasMore: boolean

  constructor(items: Iterable<T>, perPage: number, currentPage?: number, options: PaginatorOptions = {}) {
    super(items, perPage, options, currentPage)
    this.hasMore = this.collection.count() > perPage
    this.collection = this.collection.slice(0, perPage)
  }

  hasMorePages(): boolean {
    return this.hasMore
  }

  override through<U>(callback: (item: T, index: number) => U): Paginator<U> {
    return super.through(callback) as Paginator<U>
  }

  hasPages(): boolean {
    return this.currentPageValue !== 1 || this.hasMore
  }

  onLastPage(): boolean {
    return !this.hasMore
  }

  nextPageUrl(): string | null {
    return this.hasMore ? this.url(this.currentPageValue + 1) : null
  }

  toArray(): Record<string, unknown> {
    return {
      current_page: this.currentPageValue,
      current_page_url: this.url(this.currentPageValue),
      data: this.itemsToArray(),
      first_page_url: this.url(1),
      from: this.firstItem(),
      next_page_url: this.nextPageUrl(),
      path: this.path(),
      per_page: this.perPageValue,
      prev_page_url: this.previousPageUrl(),
      to: this.lastItem(),
    }
  }
}
