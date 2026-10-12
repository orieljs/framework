import { AbstractPaginator, type PaginatorOptions } from './AbstractPaginator'

export interface PaginationLink {
  url: string | null
  label: string
  active: boolean
}

/** Page number → URL, in page order. */
type UrlRange = Array<[number, string]>

/**
 * paginate(): knows the total, so it can render every page link (Laravel's LengthAwarePaginator).
 * JSON: current_page, data, first_page_url, from, last_page, last_page_url, links, next_page_url, path, per_page,
 * prev_page_url, to, total.
 */
export class LengthAwarePaginator<T> extends AbstractPaginator<T> {
  protected readonly lastPageValue: number

  constructor(
    items: Iterable<T>,
    protected readonly totalValue: number,
    perPage: number,
    currentPage?: number,
    options: PaginatorOptions = {},
  ) {
    super(items, perPage, options, currentPage)
    this.lastPageValue = Math.max(Math.ceil(totalValue / perPage), 1)
  }

  total(): number {
    return this.totalValue
  }

  override through<U>(callback: (item: T, index: number) => U): LengthAwarePaginator<U> {
    return super.through(callback) as LengthAwarePaginator<U>
  }

  lastPage(): number {
    return this.lastPageValue
  }

  hasPages(): boolean {
    return this.currentPageValue !== 1 || this.hasMorePages()
  }

  hasMorePages(): boolean {
    return this.currentPageValue < this.lastPageValue
  }

  onLastPage(): boolean {
    return !this.hasMorePages()
  }

  nextPageUrl(): string | null {
    return this.hasMorePages() ? this.url(this.currentPageValue + 1) : null
  }

  /**
   * The page links Laravel renders: previous, the page window with '...' gaps, next. The labels are plain text
   * ("« Previous", "Next »"), not Laravel's `&laquo;` entities, so a page can print them as text.
   */
  linkCollection(): PaginationLink[] {
    const links: PaginationLink[] = [{ url: this.previousPageUrl(), label: '\u00AB Previous', active: false }]
    for (const element of this.elements()) {
      if (element === '...') links.push({ url: null, label: '...', active: false })
      else for (const [page, url] of element) links.push({ url, label: String(page), active: page === this.currentPageValue })
    }
    links.push({ url: this.nextPageUrl(), label: 'Next \u00BB', active: false })
    return links
  }

  /** Laravel's UrlWindow: the first pages, the slider around the current page and the last pages, with '...' between. */
  protected elements(): Array<UrlRange | '...'> {
    const window = this.urlWindow()
    const elements: Array<UrlRange | '...' | undefined> = [
      window.first,
      window.slider ? '...' : undefined,
      window.slider,
      window.last ? '...' : undefined,
      window.last,
    ]
    return elements.filter((element): element is UrlRange | '...' => element !== undefined && element.length > 0)
  }

  private urlWindow(): { first?: UrlRange; slider?: UrlRange; last?: UrlRange } {
    const onEachSide = this.onEachSideCount
    const last = this.lastPageValue
    const current = this.currentPageValue
    if (last < onEachSide * 2 + 8) return { first: this.range(1, last) }
    const window = onEachSide + 4
    if (!this.hasPages()) return {}
    if (current <= window) return { first: this.range(1, window + onEachSide), last: this.range(last - 1, last) }
    if (current > last - window) return { first: this.range(1, 2), last: this.range(last - (window + (onEachSide - 1)), last) }
    return {
      first: this.range(1, 2),
      slider: this.range(current - onEachSide, current + onEachSide),
      last: this.range(last - 1, last),
    }
  }

  private range(from: number, to: number): UrlRange {
    const pages: UrlRange = []
    for (let page = from; page <= to; page++) pages.push([page, this.url(page)])
    return pages
  }

  toArray(): Record<string, unknown> {
    return {
      current_page: this.currentPageValue,
      data: this.itemsToArray(),
      first_page_url: this.url(1),
      from: this.firstItem(),
      last_page: this.lastPageValue,
      last_page_url: this.url(this.lastPageValue),
      links: this.linkCollection(),
      next_page_url: this.nextPageUrl(),
      path: this.path(),
      per_page: this.perPageValue,
      prev_page_url: this.previousPageUrl(),
      to: this.lastItem(),
      total: this.totalValue,
    }
  }
}
