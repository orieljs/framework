import {
  afterNextRender,
  computed,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  type EmbeddedViewRef,
  inject,
  Injector,
  input,
  type Signal,
  signal,
  TemplateRef,
  untracked,
  ViewContainerRef,
} from '@angular/core'
import { router, type ReloadOptions } from '@inertiajs/core'
import { usePage } from './page.js'
import { valueAt } from './props.js'

/** The template context of `*oWhenVisible`: `let fetching` is a signal, true while the props load. */
export interface WhenVisibleContext {
  $implicit: Signal<boolean>
}

/**
 * Inertia's WhenVisible as a structural directive: when the place where it renders scrolls into view, it reloads
 * the given props (a partial reload), then renders its template. The fallback template shows until then.
 *
 * `<ul *oWhenVisible="'comments'; fallback: loading; buffer: 200; let fetching">…</ul>`
 */
@Directive({ selector: '[oWhenVisible]' })
export class WhenVisible {
  /** The props to load (dotted paths allowed); without it, only `params` decide the reload. */
  readonly oWhenVisible = input<string | string[]>()
  readonly oWhenVisibleFallback = input<TemplateRef<unknown>>()
  /** Start loading this many pixels before the element is visible. */
  readonly oWhenVisibleBuffer = input(0)
  /** Extra reload options (data, headers, callbacks…). */
  readonly oWhenVisibleParams = input<ReloadOptions>({})
  /** Reload every time it becomes visible again, not only the first time. */
  readonly oWhenVisibleAlways = input(false)

  private readonly template = inject<TemplateRef<WhenVisibleContext>>(TemplateRef)
  private readonly container = inject(ViewContainerRef)
  private readonly anchor = inject<ElementRef<Comment>>(ElementRef).nativeElement
  private readonly injector = inject(Injector)
  private readonly page = usePage()
  private readonly loaded = signal(false)
  private readonly fetching = signal(false)
  private readonly keys = computed(() => [this.oWhenVisible() ?? []].flat())
  private readonly exists = computed(() => {
    const props = this.page().props as Record<string, unknown>
    const keys = this.keys()
    return keys.length > 0 && keys.every((key) => valueAt(props, key) !== undefined)
  })
  private observer: IntersectionObserver | undefined
  private sentinel: HTMLElement | undefined
  private shown: 'content' | 'fallback' | undefined

  static ngTemplateContextGuard(_directive: WhenVisible, _context: unknown): _context is WhenVisibleContext {
    return true
  }

  constructor() {
    effect(() => {
      const exists = this.exists()
      untracked(() => {
        this.loaded.set(exists)
        if (exists && !this.oWhenVisibleAlways()) return this.stopObserving()
        if (this.observer === undefined || !exists) afterNextRender(() => this.observe(), { injector: this.injector })
      })
    })
    effect(() => {
      const shown = this.loaded() ? 'content' : 'fallback'
      const fallback = this.oWhenVisibleFallback()
      untracked(() => {
        if (shown === this.shown) return
        this.shown = shown
        this.container.clear()
        if (shown === 'content') this.container.createEmbeddedView(this.template, { $implicit: this.fetching.asReadonly() })
        else if (fallback) this.container.createEmbeddedView(fallback)
      })
    })
    inject(DestroyRef).onDestroy(() => this.stopObserving())
  }

  private observe(): void {
    if (this.loaded() && !this.oWhenVisibleAlways()) return
    this.observer?.disconnect()
    this.sentinel ??= this.anchor.ownerDocument.createElement('div')
    if (!this.sentinel.isConnected) {
      // Angular puts a container's views before its anchor comment: observe from the top of what renders, not below it.
      const first = (this.container.get(0) as EmbeddedViewRef<unknown> | null)?.rootNodes[0] as Node | undefined
      const before = first ?? this.anchor
      before.parentNode?.insertBefore(this.sentinel, before)
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || this.fetching() || (!this.oWhenVisibleAlways() && this.loaded())) return
        this.fetching.set(true)
        const params = this.oWhenVisibleParams()
        const keys = this.keys()
        router.reload({
          preserveErrors: true,
          ...params,
          ...(keys.length > 0 ? { only: keys } : {}),
          onStart: (visit) => {
            this.fetching.set(true)
            return params.onStart?.(visit)
          },
          onFinish: (visit) => {
            this.loaded.set(true)
            this.fetching.set(false)
            if (!this.oWhenVisibleAlways()) this.stopObserving()
            return params.onFinish?.(visit)
          },
        })
      },
      { rootMargin: `${this.oWhenVisibleBuffer()}px` },
    )
    this.observer.observe(this.sentinel)
  }

  private stopObserving(): void {
    this.observer?.disconnect()
    this.observer = undefined
    this.sentinel?.remove()
  }
}
