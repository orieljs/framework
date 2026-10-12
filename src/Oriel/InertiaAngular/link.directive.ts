import { booleanAttribute, computed, Directive, ElementRef, inject, input, type OnDestroy, type OnInit, signal } from '@angular/core'
import {
  config,
  mergeDataIntoQueryString,
  router,
  shouldIntercept,
  type CacheForOption,
  type LinkPrefetchOption,
  type Method,
  type QueryStringArrayFormatOption,
  type RequestPayload,
  type VisitCallbacks,
  type VisitOptions,
} from '@inertiajs/core'

const optionalBoolean = (value: unknown): boolean | undefined => (value === undefined || value === null ? undefined : booleanAttribute(value))

/** preserveScroll / preserveState as Inertia takes them: a boolean (a bare attribute is true), 'errors' or a function of the page. */
type PreserveOption = NonNullable<VisitOptions['preserveScroll']>
const preserveOption = (value: unknown): PreserveOption | undefined =>
  typeof value === 'function' || value === 'errors' ? (value as PreserveOption) : optionalBoolean(value)

/**
 * Inertia's Link as a directive: `<a oLink [href]="route('posts.index')">`, `<button oLink [href]="…" method="delete">`.
 * A plain left click visits through the router instead of loading the page; the inputs mirror LinkProps. Non-GET
 * links should be buttons. While its visit runs the element has a `data-loading` attribute.
 */
@Directive({
  selector: '[oLink]',
  host: {
    '[attr.href]': 'isAnchor ? url() : null',
    '[attr.type]': 'isButton ? "button" : null',
    '[attr.data-loading]': 'inFlight() > 0 ? "" : null',
    '(click)': 'onClick($event)',
    '(mouseenter)': 'onMouseEnter()',
    '(mouseleave)': 'onMouseLeave()',
    '(mousedown)': 'onMouseDown($event)',
  },
})
export class Link implements OnInit, OnDestroy {
  /** A URL, or the result of route(). */
  readonly href = input.required<string>()
  readonly method = input<Method>('get')
  readonly data = input<RequestPayload>({})
  readonly replace = input(false, { transform: booleanAttribute })
  readonly preserveScroll = input<PreserveOption, unknown>(false, { transform: (value) => preserveOption(value) ?? false })
  /** Default: true for non-GET visits, false for GET (like the official Link). */
  readonly preserveState = input<PreserveOption | undefined, unknown>(undefined, { transform: preserveOption })
  readonly only = input<string[]>([])
  readonly except = input<string[]>([])
  readonly headers = input<Record<string, string>>({})
  /** Prefetch on hover (a bare `prefetch`, true or 'hover'), on mousedown ('click') or when the link renders ('mount'). */
  readonly prefetch = input<boolean | LinkPrefetchOption | LinkPrefetchOption[], boolean | '' | LinkPrefetchOption | LinkPrefetchOption[]>(false, {
    transform: (value) => (value === '' ? true : value),
  })
  /** How long a prefetched response stays fresh (default: the `prefetch.cacheFor` config). */
  readonly cacheFor = input<CacheForOption | CacheForOption[]>(0)
  /** Cache tags for the prefetched response, to invalidate it by tag. */
  readonly cacheTags = input<string | string[]>([])
  readonly preserveUrl = input(false, { transform: booleanAttribute })
  readonly async = input(false, { transform: booleanAttribute })
  /** `true`, or a function that receives the browser's ViewTransition. */
  readonly viewTransition = input<NonNullable<VisitOptions['viewTransition']>, unknown>(false, {
    transform: (value) => (typeof value === 'function' ? (value as (transition: ViewTransition) => void) : booleanAttribute(value)),
  })
  readonly queryStringArrayFormat = input<QueryStringArrayFormatOption>('brackets')

  /** Visit callbacks, called after the directive's own bookkeeping. Returning false from onBefore cancels the visit. */
  readonly onBefore = input<VisitCallbacks['onBefore']>()
  readonly onStart = input<VisitCallbacks['onStart']>()
  readonly onProgress = input<VisitCallbacks['onProgress']>()
  readonly onSuccess = input<VisitCallbacks['onSuccess']>()
  readonly onError = input<VisitCallbacks['onError']>()
  readonly onFinish = input<VisitCallbacks['onFinish']>()
  readonly onCancel = input<VisitCallbacks['onCancel']>()
  readonly onCancelToken = input<VisitCallbacks['onCancelToken']>()
  /** Prefetch callbacks, passed to router.prefetch. */
  readonly onPrefetching = input<VisitCallbacks['onPrefetching']>()
  readonly onPrefetched = input<VisitCallbacks['onPrefetched']>()

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  protected readonly isAnchor = this.element.tagName === 'A'
  protected readonly isButton = this.element.tagName === 'BUTTON'
  protected readonly inFlight = signal(0)
  private hoverTimeout: ReturnType<typeof setTimeout> | undefined

  private readonly merged = computed(() => mergeDataIntoQueryString(this.method(), this.href(), this.data(), this.queryStringArrayFormat()))
  protected readonly url = computed(() => this.merged()[0])
  private readonly modes = computed<LinkPrefetchOption[]>(() => {
    const prefetch = this.prefetch()
    if (prefetch === true) return ['hover']
    if (prefetch === false) return []
    return Array.isArray(prefetch) ? prefetch : [prefetch]
  })

  ngOnInit(): void {
    if (this.modes().includes('mount')) this.prefetchNow()
  }

  ngOnDestroy(): void {
    clearTimeout(this.hoverTimeout)
  }

  private options(): VisitOptions {
    return {
      data: this.merged()[1],
      method: this.method(),
      replace: this.replace(),
      preserveScroll: this.preserveScroll(),
      preserveState: this.preserveState() ?? this.method() !== 'get',
      only: this.only(),
      except: this.except(),
      headers: this.headers(),
      preserveUrl: this.preserveUrl(),
      async: this.async(),
      queryStringArrayFormat: this.queryStringArrayFormat(),
    }
  }

  protected onClick(event: MouseEvent): void {
    clearTimeout(this.hoverTimeout)
    if (!shouldIntercept(event)) return
    event.preventDefault()
    router.visit(this.url(), {
      ...this.options(),
      viewTransition: this.viewTransition(),
      onCancelToken: (token) => this.onCancelToken()?.(token),
      onBefore: (visit) => this.onBefore()?.(visit),
      onStart: (visit) => {
        this.inFlight.update((count) => count + 1)
        this.onStart()?.(visit)
      },
      onProgress: (event) => this.onProgress()?.(event),
      onFinish: (visit) => {
        this.inFlight.update((count) => count - 1)
        this.onFinish()?.(visit)
      },
      onCancel: () => this.onCancel()?.(),
      onSuccess: (page) => this.onSuccess()?.(page),
      onError: (errors) => this.onError()?.(errors),
    })
  }

  protected onMouseEnter(): void {
    if (!this.modes().includes('hover')) return
    this.hoverTimeout = setTimeout(() => this.prefetchNow(), config.get('prefetch.hoverDelay'))
  }

  protected onMouseLeave(): void {
    clearTimeout(this.hoverTimeout)
  }

  protected onMouseDown(event: MouseEvent): void {
    if (this.modes().includes('click') && shouldIntercept(event)) this.prefetchNow()
  }

  private prefetchNow(): void {
    const modes = this.modes()
    const cacheFor = this.cacheFor() !== 0 ? this.cacheFor() : modes.length === 1 && modes[0] === 'click' ? 0 : config.get('prefetch.cacheFor')
    router.prefetch(this.url(), { ...this.options(), onPrefetching: this.onPrefetching(), onPrefetched: this.onPrefetched() }, { cacheFor, cacheTags: this.cacheTags() })
  }
}
