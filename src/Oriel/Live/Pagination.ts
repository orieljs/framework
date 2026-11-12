import type { Htmlable } from '@orieljs/contracts'
import { LiveError } from './errors'
import { escapeAttribute } from './html'

/**
 * What <Pagination> reads from a paginator. Structural, since Live can't import Database: paginate()'s
 * LengthAwarePaginator (with lastPage(), so page buttons) and simplePaginate()'s Paginator (Previous and Next only).
 */
export interface PaginationSource {
  currentPage(): number
  lastPage?(): number
  hasMorePages(): boolean
  onFirstPage(): boolean
  /** Page buttons on each side of the current one (the paginator's onEachSide(), 3 by default). */
  readonly onEachSideCount?: number
  /** Not cursorPaginate(): its pages are cursors, which a component's page number can't follow. */
  readonly nextCursor?: never
}

export interface PaginationProps {
  paginator: PaginationSource
  /** Classes for the <nav>, such as its layout ("flex gap-2"); in your file, so Tailwind generates them. */
  class?: string
  /** Classes for Previous, Next and the page buttons, the kits' `btn btn-secondary` unless you say; '' for none. */
  buttonClass?: string
  /** Classes for the current page's button, the kits' `btn` unless you say; '' for none. */
  currentClass?: string
}

type WindowItem = number | '...'

/** Laravel's UrlWindow: the first pages, the slider around the current page and the last pages, with gaps. */
function urlWindow(current: number, last: number, onEachSide: number): WindowItem[] {
  const range = (from: number, to: number) => Array.from({ length: Math.max(to - from + 1, 0) }, (_, index) => from + index)
  if (last < onEachSide * 2 + 8) return range(1, last)
  const size = onEachSide + 4
  if (current <= size) return [...range(1, size + onEachSide), '...', ...range(last - 1, last)]
  if (current > last - size) return [...range(1, 2), '...', ...range(last - (size + (onEachSide - 1)), last)]
  return [...range(1, 2), '...', ...range(current - onEachSide, current + onEachSide), '...', ...range(last - 1, last)]
}

const classAttribute = (classes: string) => (classes === '' ? '' : ` class="${escapeAttribute(classes)}"`)

function button(label: string, action: string | undefined, classes: string, attributes = ''): string {
  const live = action === undefined ? ' disabled' : ` o:click="${escapeAttribute(action)}"`
  return `<button type="button"${classAttribute(classes)}${attributes}${live}>${escapeAttribute(label)}</button>`
}

/**
 * Livewire's pagination links for a WithPagination component: `<Pagination paginator={posts} />` in render(). A
 * <nav aria-label="Pagination"> with « Previous, the page buttons and Next » as Live actions (previousPage,
 * gotoPage(n), nextPage), the current page marked aria-current="page", the ends disabled, the kits' theme classes
 * (btn, btn-secondary) unless `buttonClass` and `currentClass` say otherwise. Nothing when everything fits on one page.
 * The address bar is left alone.
 */
export function Pagination({ paginator, class: className, buttonClass = 'btn btn-secondary', currentClass = 'btn' }: PaginationProps): Htmlable {
  if (typeof (paginator as { nextCursor?: unknown }).nextCursor === 'function') {
    throw new LiveError('<Pagination> needs paginate() or simplePaginate(): a cursor paginator has no page numbers.')
  }
  const current = paginator.currentPage()
  const onFirst = paginator.onFirstPage()
  const hasMore = paginator.hasMorePages()
  if (onFirst && !hasMore) return { toHtml: () => '' }
  const parts = [button('« Previous', onFirst ? undefined : 'previousPage', buttonClass)]
  if (typeof paginator.lastPage === 'function') {
    const onEachSide = Number.isInteger(paginator.onEachSideCount) && paginator.onEachSideCount! >= 0 ? paginator.onEachSideCount! : 3
    for (const page of urlWindow(current, paginator.lastPage(), onEachSide)) {
      if (page === '...') parts.push('<span aria-hidden="true">...</span>')
      else if (page === current) parts.push(`<button type="button"${classAttribute(currentClass)} aria-current="page" disabled>${page}</button>`)
      else parts.push(button(String(page), `gotoPage(${page})`, buttonClass, ` aria-label="Go to page ${page}"`))
    }
  }
  parts.push(button('Next »', hasMore ? 'nextPage' : undefined, buttonClass))
  const html = `<nav aria-label="Pagination"${classAttribute(className ?? '')}>${parts.join('')}</nav>`
  return { toHtml: () => html }
}
