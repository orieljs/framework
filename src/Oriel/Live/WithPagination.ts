import { AsyncLocalStorage } from 'node:async_hooks'
import type { PaginationState } from '@orieljs/contracts'
import type { Component } from './Component'

/** Marks the prototypes WithPagination() creates (Symbol.for, so two copies of the package agree). */
const PAGINATED = Symbol.for('oriel:live.pagination')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ComponentConstructor = abstract new (...args: any[]) => Component

/** What WithPagination() adds to a component: its page and the actions that move it. */
export interface Paginated {
  /** The current page. The browser may set it; Live reads it as a page number. */
  page: number
  nextPage(): Promise<void>
  previousPage(): Promise<void>
  gotoPage(page: number | string): Promise<void>
  resetPage(): Promise<void>
  setPage(page: number | string): Promise<void>
}

/** A page number from the browser: a whole number of at least 1 (decimals rounded down), anything else page 1. */
export function toPage(value: unknown): number {
  const page = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  return Number.isFinite(page) && page >= 1 ? Math.min(Math.floor(page), Number.MAX_SAFE_INTEGER) : 1
}

async function hook(instance: object, name: string, ...args: unknown[]): Promise<void> {
  const method = (instance as Record<string, unknown>)[name]
  if (typeof method === 'function') await (method as (...values: unknown[]) => unknown).apply(instance, args)
}

/**
 * Livewire's WithPagination: `class Posts extends WithPagination(Component)`. The public `page` (1 to start; there
 * is no address-bar sync) is what `paginate()` shows in the component (in `render()`, `mount()`, `hydrate()`, the
 * update hooks and actions, or in a `@Computed` getter any of them reads), and its page links are built on the
 * page's URL. The actions move it: `o:click="nextPage"`, `previousPage`, `gotoPage(3)`, `setPage(3)`,
 * `resetPage` (call it from `updatedSearch()` so a new search starts on page 1). `updatingPage(page)` and
 * `updatedPage(page)` run around every change. One paginator per component: other page names read the request.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function WithPagination<TBase extends ComponentConstructor>(Base: TBase): TBase & (abstract new (...args: any[]) => Paginated) {
  abstract class WithPaginationMixin extends Base implements Paginated {
    page = 1

    nextPage(): Promise<void> {
      return this.setPage(toPage(this.page) + 1)
    }

    previousPage(): Promise<void> {
      return this.setPage(Math.max(toPage(this.page) - 1, 1))
    }

    gotoPage(page: number | string): Promise<void> {
      return this.setPage(page)
    }

    resetPage(): Promise<void> {
      return this.setPage(1)
    }

    async setPage(page: number | string): Promise<void> {
      const next = toPage(page)
      await hook(this, 'updatingPage', next)
      this.page = next
      await hook(this, 'updatedPage', next)
    }
  }
  Object.defineProperty(WithPaginationMixin.prototype, PAGINATED, { value: true })
  return WithPaginationMixin
}

function isPaginated(component: Component): component is Component & { page: unknown } {
  return (component as unknown as Record<symbol, unknown>)[PAGINATED] === true
}

/** The WithPagination component whose mount(), update or render() is running, and its page's URL; else undefined. */
const rendering = new AsyncLocalStorage<{ component: Component & { page: unknown }; url: string } | undefined>()

/**
 * Runs `run` (a component's mount(), its update's hooks and actions, or its render()) with `component` as the one
 * PaginationState answers for: its page and `url` when it uses WithPagination, nothing (so the request decides) when
 * it doesn't. Nested components each run their own.
 */
export function renderPaginated<T>(component: Component, url: string, run: () => T): T {
  return rendering.run(isPaginated(component) ? { component, url } : undefined, run)
}

/** Runs `run` outside any WithPagination component's window, so the request decides (a nested child's mount). */
export function outsidePagination<T>(run: () => T): T {
  return rendering.run(undefined, run)
}

/**
 * The PaginationState Live binds: while a WithPagination component's mount(), update or render() runs, its page
 * (written back as a page number) for the default page name, and its page's URL as the links' path. Otherwise
 * undefined: the request decides.
 */
export const livePaginationState: PaginationState = {
  currentPage(pageName) {
    const current = rendering.getStore()
    if (current === undefined || pageName !== 'page') return undefined
    const page = toPage(current.component.page)
    current.component.page = page
    return page
  },
  currentPath() {
    return rendering.getStore()?.url
  },
}
