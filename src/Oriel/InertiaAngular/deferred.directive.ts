import { computed, DestroyRef, Directive, effect, type EmbeddedViewRef, inject, input, type Signal, signal, TemplateRef, untracked, ViewContainerRef } from '@angular/core'
import { isSameUrlWithoutQueryOrHash, partialReloadRequestsSomeProps, router, type PendingVisit } from '@inertiajs/core'
import { usePage } from './page.js'
import { valueAt } from './props.js'

/** The template context of `*oDeferred`: `let reloading` is a signal, true while a partial reload fetches the props again. */
export interface DeferredContext {
  $implicit: Signal<boolean>
}

/**
 * Inertia's Deferred as a structural directive: renders its template once the deferred props exist, and the
 * fallback template until then.
 *
 * `<ul *oDeferred="'permissions'; fallback: loading; let reloading">…</ul> <ng-template #loading>Loading…</ng-template>`
 */
@Directive({ selector: '[oDeferred]' })
export class Deferred {
  /** The deferred prop, or props (dotted paths allowed), the template needs. */
  readonly oDeferred = input.required<string | string[]>()
  /** Shown while the props are missing. */
  readonly oDeferredFallback = input<TemplateRef<unknown>>()

  private readonly template = inject<TemplateRef<DeferredContext>>(TemplateRef)
  private readonly container = inject(ViewContainerRef)
  private readonly page = usePage()
  private readonly reloading = signal(false)
  private readonly keys = computed(() => [this.oDeferred()].flat())
  private readonly loaded = computed(() => {
    const page = this.page()
    const rescued = new Set((page as { rescuedProps?: string[] }).rescuedProps ?? [])
    const props = page.props as Record<string, unknown>
    return this.keys().every((key) => valueAt(props, key) !== undefined && !rescued.has(key))
  })
  private shown: 'content' | 'fallback' | undefined
  private view: EmbeddedViewRef<unknown> | undefined

  static ngTemplateContextGuard(_directive: Deferred, _context: unknown): _context is DeferredContext {
    return true
  }

  constructor() {
    effect(() => {
      const loaded = this.loaded()
      const fallback = this.oDeferredFallback()
      untracked(() => this.render(loaded ? 'content' : 'fallback', fallback))
    })
    const active = new Set<PendingVisit>()
    const offStart = router.on('start', (event) => {
      const visit = event.detail.visit
      if (visit.preserveState === true && isSameUrlWithoutQueryOrHash(visit.url, window.location) && partialReloadRequestsSomeProps(visit, this.keys())) {
        active.add(visit)
        this.reloading.set(true)
      }
    })
    const offFinish = router.on('finish', (event) => {
      if (active.delete(event.detail.visit)) this.reloading.set(active.size > 0)
    })
    inject(DestroyRef).onDestroy(() => {
      offStart()
      offFinish()
    })
  }

  private render(shown: 'content' | 'fallback', fallback: TemplateRef<unknown> | undefined): void {
    if (shown === this.shown && (shown === 'content' || this.view !== undefined || fallback === undefined)) return
    this.container.clear()
    this.shown = shown
    this.view =
      shown === 'content'
        ? this.container.createEmbeddedView(this.template, { $implicit: this.reloading.asReadonly() })
        : fallback && this.container.createEmbeddedView(fallback)
  }
}
