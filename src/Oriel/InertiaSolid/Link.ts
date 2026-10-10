import {
  config,
  mergeDataIntoQueryString,
  router,
  shouldIntercept,
  type Method,
  type PrefetchOptions,
  type RequestPayload,
  type VisitOptions,
} from '@inertiajs/core'
import type { LinkProps as OrielLinkProps } from '@orieljs/inertia-client'
import { createComponent, createMemo, mergeProps, onCleanup, onMount, splitProps, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'

/** Link's props: Oriel's LinkProps, Inertia's visit callbacks and options, any attribute of the element, and children. */
export type LinkProps = OrielLinkProps &
  Pick<
    VisitOptions,
    | 'onCancelToken'
    | 'onBefore'
    | 'onStart'
    | 'onProgress'
    | 'onFinish'
    | 'onCancel'
    | 'onSuccess'
    | 'onError'
    | 'onPrefetching'
    | 'onPrefetched'
    | 'preserveUrl'
    | 'async'
    | 'queryStringArrayFormat'
    | 'viewTransition'
  > &
  Partial<PrefetchOptions> & {
    children?: JSX.Element
    onClick?: (event: MouseEvent) => void
    onMouseEnter?: (event: MouseEvent) => void
    onMouseLeave?: (event: MouseEvent) => void
    onMouseDown?: (event: MouseEvent) => void
    [attribute: string]: unknown
  }

const LINK_KEYS = [
  'href',
  'method',
  'data',
  'replace',
  'preserveScroll',
  'preserveState',
  'preserveUrl',
  'only',
  'except',
  'headers',
  'queryStringArrayFormat',
  'async',
  'viewTransition',
  'as',
  'prefetch',
  'cacheFor',
  'cacheTags',
  'children',
  'onClick',
  'onMouseEnter',
  'onMouseLeave',
  'onMouseDown',
  'onCancelToken',
  'onBefore',
  'onStart',
  'onProgress',
  'onFinish',
  'onCancel',
  'onSuccess',
  'onError',
  'onPrefetching',
  'onPrefetched',
] as const

/**
 * The element's class props. Solid's server rendering of a spread `class` appends a space ("nav-link "), so a class
 * on its own is set as the attribute; with a classList, both are spread as given.
 */
function classProps(classes: { class?: unknown; classList?: unknown }): object {
  if ('classList' in classes) return classes
  return {
    get 'attr:class'() {
      return classes.class
    },
  }
}

/**
 * An Inertia link: `<Link href={route('posts.show', { post: 1 })}>`. A plain left click visits through the router
 * instead of loading the page; modified clicks (new tab) are left to the browser. A non-GET link renders a button.
 * `prefetch` (`true` = `'hover'`, `'click'`, `'mount'`) loads the page into core's prefetch cache ahead of the visit.
 * The visit callbacks (`onBefore`, `onSuccess`, …) and options (`preserveUrl`, `async`, …) go to the router.
 */
export function Link(props: LinkProps): JSX.Element {
  const [own, classes, attributes] = splitProps(props, LINK_KEYS, ['class', 'classList'])
  const method = createMemo(() => (own.method ?? 'get').toLowerCase() as Method)
  const tag = createMemo(() => {
    const as = (own.as ?? 'a').toLowerCase()
    return as === 'a' && method() !== 'get' ? 'button' : as
  })
  const target = createMemo(() =>
    mergeDataIntoQueryString(method(), own.href, (own.data ?? {}) as RequestPayload, own.queryStringArrayFormat ?? 'brackets'),
  )
  const baseOptions = (): VisitOptions => ({
    data: target()[1] as VisitOptions['data'],
    method: method(),
    preserveScroll: own.preserveScroll ?? false,
    preserveState: own.preserveState ?? method() !== 'get',
    preserveUrl: own.preserveUrl ?? false,
    replace: own.replace ?? false,
    only: own.only ?? [],
    except: own.except ?? [],
    headers: own.headers ?? {},
    async: own.async ?? false,
  })
  const visitOptions = (): VisitOptions => ({
    ...baseOptions(),
    viewTransition: own.viewTransition ?? false,
    onCancelToken: own.onCancelToken,
    onBefore: own.onBefore,
    onStart: own.onStart,
    onProgress: own.onProgress,
    onFinish: own.onFinish,
    onCancel: own.onCancel,
    onSuccess: own.onSuccess,
    onError: own.onError,
  })
  const modes = createMemo(() => (own.prefetch === true ? ['hover'] : own.prefetch ? [own.prefetch] : []))
  // A click-only prefetch is used by the click that follows it, never cached for later.
  const cacheFor = () => {
    const value = own.cacheFor ?? 0
    if (value !== 0) return value
    return modes().length === 1 && modes()[0] === 'click' ? 0 : config.get('prefetch.cacheFor')
  }
  const prefetch = () => {
    if (method() !== 'get') return
    const options = { ...baseOptions(), onPrefetching: own.onPrefetching, onPrefetched: own.onPrefetched }
    router.prefetch(target()[0], options, { cacheFor: cacheFor(), cacheTags: own.cacheTags ?? [] })
  }
  let hoverTimer: ReturnType<typeof setTimeout> | undefined
  onMount(() => {
    if (modes().includes('mount')) prefetch()
  })
  onCleanup(() => clearTimeout(hoverTimer))

  return createComponent(
    Dynamic,
    mergeProps(attributes, classProps(classes), {
      get component() {
        return tag()
      },
      get href() {
        return tag() === 'a' ? target()[0] : undefined
      },
      get type() {
        return tag() === 'button' ? 'button' : undefined
      },
      get children() {
        return own.children
      },
      onClick: (event: MouseEvent) => {
        // A click within the hover delay visits now: no prefetch after it.
        clearTimeout(hoverTimer)
        own.onClick?.(event)
        if (!shouldIntercept(event)) return
        event.preventDefault()
        router.visit(target()[0], visitOptions())
      },
      onMouseEnter: (event: MouseEvent) => {
        own.onMouseEnter?.(event)
        if (!modes().includes('hover')) return
        clearTimeout(hoverTimer)
        hoverTimer = setTimeout(prefetch, config.get('prefetch.hoverDelay'))
      },
      onMouseLeave: (event: MouseEvent) => {
        own.onMouseLeave?.(event)
        clearTimeout(hoverTimer)
      },
      onMouseDown: (event: MouseEvent) => {
        own.onMouseDown?.(event)
        if (modes().includes('click') && shouldIntercept(event)) prefetch()
      },
    }),
  )
}
