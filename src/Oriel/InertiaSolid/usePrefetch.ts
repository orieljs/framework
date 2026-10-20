import { router, type VisitOptions } from '@inertiajs/core'
import { createSignal, getOwner, onCleanup } from 'solid-js'
import { isServer } from 'solid-js/web'

/** What usePrefetch() returns: every field is reactive. */
export interface SolidPrefetch {
  readonly lastUpdatedAt: number | null
  readonly isPrefetching: boolean
  readonly isPrefetched: boolean
  /** Drops the current page's prefetched response. */
  flush(): void
}

/** Inertia's usePrefetch: whether the current page is being (or has been) prefetched, and when it was last fetched. */
export function usePrefetch(options: VisitOptions = {}): SolidPrefetch {
  const path = () => window.location.pathname
  const cached = isServer ? null : router.getCached(path(), options)
  const inFlight = isServer ? null : router.getPrefetching(path(), options)
  const [lastUpdatedAt, setLastUpdatedAt] = createSignal<number | null>(cached?.staleTimestamp ?? null)
  const [isPrefetching, setIsPrefetching] = createSignal(inFlight !== null)
  const [isPrefetched, setIsPrefetched] = createSignal(cached !== null)
  if (!isServer) {
    const stopPrefetching = router.on('prefetching', (event) => {
      if (event.detail.visit.url.pathname === path()) setIsPrefetching(true)
    })
    const stopPrefetched = router.on('prefetched', (event) => {
      if (event.detail.visit.url.pathname !== path()) return
      setIsPrefetching(false)
      setIsPrefetched(true)
      setLastUpdatedAt(event.detail.fetchedAt)
    })
    if (getOwner() !== null) {
      onCleanup(() => {
        stopPrefetching()
        stopPrefetched()
      })
    }
  }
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
