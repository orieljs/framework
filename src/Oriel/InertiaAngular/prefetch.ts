import { DestroyRef, inject, signal } from '@angular/core'
import { router, type VisitOptions } from '@inertiajs/core'

/** What usePrefetch() returns: every field reads a signal. */
export interface InertiaPrefetch {
  readonly lastUpdatedAt: number | null
  readonly isPrefetching: boolean
  readonly isPrefetched: boolean
  /** Drops the current page's prefetched response. */
  flush(): void
}

/**
 * Inertia's usePrefetch: whether the current page is being (or was) prefetched, and when it was last fetched. Call it
 * in an injection context; it stops listening when its component is destroyed.
 */
export function usePrefetch(options: VisitOptions = {}): InertiaPrefetch {
  const path = () => window.location.pathname
  const cached = router.getCached(path(), options)
  const lastUpdatedAt = signal<number | null>(cached?.staleTimestamp ?? null)
  const isPrefetching = signal(router.getPrefetching(path(), options) !== null)
  const isPrefetched = signal(cached !== null)
  const stopPrefetching = router.on('prefetching', (event) => {
    if (event.detail.visit.url.pathname === path()) isPrefetching.set(true)
  })
  const stopPrefetched = router.on('prefetched', (event) => {
    if (event.detail.visit.url.pathname !== path()) return
    isPrefetching.set(false)
    isPrefetched.set(true)
    lastUpdatedAt.set(event.detail.fetchedAt)
  })
  inject(DestroyRef).onDestroy(() => {
    stopPrefetching()
    stopPrefetched()
  })
  return {
    get lastUpdatedAt() {
      return lastUpdatedAt()
    },
    get isPrefetching() {
      return isPrefetching()
    },
    get isPrefetched() {
      return isPrefetched()
    },
    flush() {
      router.flush(path(), options)
    },
  }
}
