import { router, type ReloadOptions } from '@inertiajs/core'
import { createComponent, createMemo, createSignal, onCleanup, type JSX } from 'solid-js'
import { Dynamic, isServer } from 'solid-js/web'
import { When } from './show'
import { usePage } from './usePage'

export interface WhenVisibleProps {
  /** The props to load (a partial reload with `only`) when the element scrolls into view. */
  data?: string | string[]
  /** Extra reload options. */
  params?: ReloadOptions
  /** Pixels around the viewport that count as visible (default 0). */
  buffer?: number
  /** The placeholder element's tag (default `div`). */
  as?: string
  /** Reload every time it becomes visible, not only the first time. */
  always?: boolean
  /** Shown until the props have loaded. */
  fallback?: JSX.Element
  children?: JSX.Element
}

/** Loads props when a placeholder scrolls into view (IntersectionObserver), showing `fallback` until then. */
export function WhenVisible(props: WhenVisibleProps): JSX.Element {
  const page = usePage()
  const keys = createMemo(() => (props.data === undefined ? [] : Array.isArray(props.data) ? props.data : [props.data]))
  const arrived = () => keys().length > 0 && keys().every((key) => (page.props as Record<string, unknown>)[key] !== undefined)
  const [loaded, setLoaded] = createSignal(false)
  let fetching = false
  let observer: IntersectionObserver | undefined
  onCleanup(() => observer?.disconnect())

  const observe = (element: Element) => {
    if (isServer) return
    observer?.disconnect()
    observer = new window.IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting !== true || fetching) return
        if (props.always !== true) observer?.disconnect()
        fetching = true
        const params = props.params ?? {}
        // Validation errors stay: the response's (empty) errors must not clear the page's.
        router.reload({
          preserveErrors: true,
          ...params,
          ...(keys().length > 0 ? { only: keys() } : {}),
          onFinish: (visit) => {
            fetching = false
            setLoaded(true)
            params.onFinish?.(visit)
          },
        })
      },
      { rootMargin: `${props.buffer ?? 0}px` },
    )
    observer.observe(element)
  }

  const visible = () => loaded() || arrived()
  return [
    createComponent(When, {
      get when() {
        return props.always === true || !visible()
      },
      get children() {
        return createComponent(Dynamic, {
          get component() {
            return props.as ?? 'div'
          },
          ref: observe,
        })
      },
    }),
    createComponent(When, {
      get when() {
        return visible()
      },
      get fallback() {
        return props.fallback
      },
      get children() {
        return props.children
      },
    }),
  ] as unknown as JSX.Element
}
