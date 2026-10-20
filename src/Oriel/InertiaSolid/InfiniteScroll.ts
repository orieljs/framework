import {
  getScrollableParent,
  useInfiniteScroll,
  type InfiniteScrollActionSlotProps,
  type InfiniteScrollComponentBaseProps,
  type InfiniteScrollRef,
  type InfiniteScrollSlotProps,
  type ReloadOptions,
  type UseInfiniteScrollProps,
} from '@inertiajs/core'
import { createComponent, createEffect, createSignal, mergeProps, onCleanup, onMount, splitProps, type JSX } from 'solid-js'
import { Dynamic, isServer } from 'solid-js/web'
import { classProps } from './classes'
import { usePage } from './usePage'

/** A slot: an element, or a function of the slot's state that returns one. */
type Slot<P> = JSX.Element | ((props: P) => JSX.Element)

export interface InfiniteScrollProps extends InfiniteScrollComponentBaseProps {
  /** The items: elements, or a function of `{ loading, loadingPrevious, loadingNext }` returning them. */
  children?: Slot<InfiniteScrollSlotProps>
  /** Elements (or CSS selectors) to use as the triggers and the items container instead of the ones it renders. */
  startElement?: string | HTMLElement
  endElement?: string | HTMLElement
  itemsElement?: string | HTMLElement
  /** What shows before and after the items (a "Load more" button in manual mode), and while a page loads. */
  previous?: Slot<InfiniteScrollActionSlotProps>
  next?: Slot<InfiniteScrollActionSlotProps>
  loading?: Slot<InfiniteScrollActionSlotProps>
  /** Options of the reloads that fetch a page. */
  params?: ReloadOptions
  /** Receives fetchNext(), fetchPrevious(), hasNext() and hasPrevious(). */
  ref?: (scroll: InfiniteScrollRef) => void
  [attribute: string]: unknown
}

const OWN = ['data', 'buffer', 'as', 'manual', 'manualAfter', 'preserveUrl', 'reverse', 'autoScroll', 'onlyNext', 'onlyPrevious', 'children', 'startElement', 'endElement', 'itemsElement', 'previous', 'next', 'loading', 'params', 'ref'] as const

const render = <P>(slot: Slot<P> | undefined, props: P): JSX.Element => (typeof slot === 'function' ? (slot as (props: P) => JSX.Element)(props) : slot)

const resolveElement = (value: string | HTMLElement | undefined, fallback: HTMLElement | undefined): HTMLElement | undefined =>
  value === undefined ? fallback : typeof value === 'string' ? ((document.querySelector(value) as HTMLElement | null) ?? undefined) : value

/**
 * Inertia's InfiniteScroll for a prop the server sends with `Inertia.scroll()`: as its end (or start) comes into view it
 * loads the next (or previous) page and merges it in, keeping the URL's page in step. `manual` (or `manualAfter`)
 * waits for the `next` slot's `fetch()`; `reverse` loads upwards, for chats. Extra attributes go on the items element
 * (a `div`, or `as`).
 */
export function InfiniteScroll(props: InfiniteScrollProps): JSX.Element {
  const [own, classes, attributes] = splitProps(props, OWN, ['class', 'classList'])
  const page = usePage()
  const scrollProp = () => (page as unknown as { scrollProps?: Record<string, { previousPage?: unknown; nextPage?: unknown }> }).scrollProps?.[own.data]
  const [loadingPrevious, setLoadingPrevious] = createSignal(false)
  const [loadingNext, setLoadingNext] = createSignal(false)
  const [requestCount, setRequestCount] = createSignal(0)
  const [hasPrevious, setHasPrevious] = createSignal(Boolean(scrollProp()?.previousPage))
  const [hasNext, setHasNext] = createSignal(Boolean(scrollProp()?.nextPage))
  const [scroll, setScroll] = createSignal<UseInfiniteScrollProps>()
  const manualMode = () => own.manual === true || ((own.manualAfter ?? 0) > 0 && requestCount() >= (own.manualAfter ?? 0))
  let start: HTMLElement | undefined
  let end: HTMLElement | undefined
  let items: HTMLElement | undefined

  onMount(() => {
    const startElement = resolveElement(own.startElement, start)
    const endElement = resolveElement(own.endElement, end)
    const itemsElement = resolveElement(own.itemsElement, items)
    if (isServer || itemsElement === undefined) return
    const scrollableParent = getScrollableParent(itemsElement)
    const sync = (instance: UseInfiniteScrollProps) => {
      setRequestCount(instance.dataManager.getRequestCount())
      setHasPrevious(instance.dataManager.hasPrevious())
      setHasNext(instance.dataManager.hasNext())
    }
    const instance: UseInfiniteScrollProps = useInfiniteScroll({
      getPropName: () => own.data,
      inReverseMode: () => own.reverse === true,
      shouldFetchNext: () => own.onlyPrevious !== true,
      shouldFetchPrevious: () => own.onlyNext !== true,
      shouldPreserveUrl: () => own.preserveUrl === true,
      getReloadOptions: () => own.params ?? {},
      getTriggerMargin: () => own.buffer ?? 0,
      getStartElement: () => startElement!,
      getEndElement: () => endElement!,
      getItemsElement: () => itemsElement,
      getScrollableParent: () => scrollableParent,
      onBeforePreviousRequest: () => setLoadingPrevious(true),
      onBeforeNextRequest: () => setLoadingNext(true),
      onCompletePreviousRequest: ({ completed }) => {
        setLoadingPrevious(false)
        if (completed) sync(instance)
      },
      onCompleteNextRequest: ({ completed }) => {
        setLoadingNext(false)
        if (completed) sync(instance)
      },
      onDataReset: () => sync(instance),
    })
    sync(instance)
    instance.elementManager.setupObservers()
    instance.elementManager.processServerLoadedElements(instance.dataManager.getLastLoadedPage())
    setScroll(instance)
    createEffect(() => (manualMode() ? instance.elementManager.disableTriggers() : instance.elementManager.enableTriggers()))
    // autoScroll defaults to reverse: a chat starts at its newest messages.
    if (own.autoScroll ?? own.reverse === true) {
      const target = scrollableParent ?? document.documentElement
      target.scrollTo({ top: target.scrollHeight, behavior: 'instant' })
    }
    own.ref?.({
      fetchNext: (options) => instance.dataManager.fetchNext(options),
      fetchPrevious: (options) => instance.dataManager.fetchPrevious(options),
      hasNext: () => instance.dataManager.hasNext(),
      hasPrevious: () => instance.dataManager.hasPrevious(),
    })
    onCleanup(() => instance.flush())
  })

  const action = (previous: boolean): InfiniteScrollActionSlotProps => {
    const auto = !manualMode() && (previous ? own.onlyNext !== true : own.onlyPrevious !== true)
    return {
      get loading() {
        return previous ? loadingPrevious() : loadingNext()
      },
      fetch: () => (previous ? scroll()?.dataManager.fetchPrevious() : scroll()?.dataManager.fetchNext()),
      get autoMode() {
        return auto
      },
      get manualMode() {
        return !auto
      },
      get hasMore() {
        return previous ? hasPrevious() : hasNext()
      },
      get hasPrevious() {
        return hasPrevious()
      },
      get hasNext() {
        return hasNext()
      },
      get loadingPrevious() {
        return loadingPrevious()
      },
      get loadingNext() {
        return loadingNext()
      },
    }
  }
  const trigger = (previous: boolean) => {
    const slot = previous ? own.previous : own.next
    const loading = () => (previous ? loadingPrevious() : loadingNext())
    return createComponent(Dynamic, {
      component: 'div',
      ref: (element: HTMLElement) => {
        if (previous) start = element
        else end = element
      },
      get children() {
        const props = action(previous)
        return slot !== undefined ? render(slot, props) : loading() ? render(own.loading, props) : null
      },
    })
  }
  const list = createComponent(
    Dynamic,
    mergeProps(attributes, classProps(classes), {
      get component() {
        return own.as ?? 'div'
      },
      ref: (element: HTMLElement) => (items = element),
      get children() {
        return render(own.children, {
          get loading() {
            return loadingPrevious() || loadingNext()
          },
          get loadingPrevious() {
            return loadingPrevious()
          },
          get loadingNext() {
            return loadingNext()
          },
        })
      },
    }),
  )
  const parts = [...(own.startElement === undefined ? [trigger(true)] : []), list, ...(own.endElement === undefined ? [trigger(false)] : [])]
  return (own.reverse === true ? parts.reverse() : parts) as unknown as JSX.Element
}
