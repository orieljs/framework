import { NgTemplateOutlet } from '@angular/common'
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  DestroyRef,
  Directive,
  effect,
  type ElementRef,
  inject,
  type OnInit,
  input,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core'
import { getScrollableParent, useInfiniteScroll, type InfiniteScrollActionSlotProps, type ReloadOptions, type UseInfiniteScrollProps } from '@inertiajs/core'
import { usePage } from './page.js'

/** The template context of the previous, next and loading templates: `let-next` is the slot's state and `fetch()`. */
export interface InfiniteScrollContext {
  $implicit: InfiniteScrollActionSlotProps
}

/** `<ng-template oInfiniteScrollPrevious let-previous>`: shown before the items (a "Load earlier" button in manual mode). */
@Directive({ selector: 'ng-template[oInfiniteScrollPrevious]' })
export class InfiniteScrollPrevious {
  readonly template = inject<TemplateRef<InfiniteScrollContext>>(TemplateRef)
  static ngTemplateContextGuard(_directive: InfiniteScrollPrevious, _context: unknown): _context is InfiniteScrollContext {
    return true
  }
}

/** `<ng-template oInfiniteScrollNext let-next>`: shown after the items (a "Load more" button in manual mode). */
@Directive({ selector: 'ng-template[oInfiniteScrollNext]' })
export class InfiniteScrollNext {
  readonly template = inject<TemplateRef<InfiniteScrollContext>>(TemplateRef)
  static ngTemplateContextGuard(_directive: InfiniteScrollNext, _context: unknown): _context is InfiniteScrollContext {
    return true
  }
}

/** `<ng-template oInfiniteScrollLoading>`: shown at the end that is loading, when that end has no template of its own. */
@Directive({ selector: 'ng-template[oInfiniteScrollLoading]' })
export class InfiniteScrollLoading {
  readonly template = inject<TemplateRef<InfiniteScrollContext>>(TemplateRef)
  static ngTemplateContextGuard(_directive: InfiniteScrollLoading, _context: unknown): _context is InfiniteScrollContext {
    return true
  }
}

const resolveElement = (value: string | HTMLElement | undefined, fallback: HTMLElement): HTMLElement =>
  value === undefined ? fallback : typeof value === 'string' ? ((document.querySelector(value) as HTMLElement | null) ?? fallback) : value

/**
 * Inertia's InfiniteScroll for a prop the server sends with `Inertia.scroll()`: as its end (or start) comes into view it
 * loads the next (or previous) page and merges it in, keeping the URL's page in step. The items are its content;
 * `manual` (or `manualAfter`) waits for the next template's `fetch()`; `reverse` loads upwards, for chats.
 *
 * `<o-infinite-scroll data="posts">@for (post of posts().data; track post.id) {…}<ng-template oInfiniteScrollNext
 * let-next>…</ng-template></o-infinite-scroll>`; `#scroll="oInfiniteScroll"` gives fetchNext() and the rest.
 */
@Component({
  selector: 'o-infinite-scroll',
  exportAs: 'oInfiniteScroll',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #start><ng-container *ngTemplateOutlet="startTemplate(); context: { $implicit: previousSlot }" /></div>
    <div #items><ng-content /></div>
    <div #end><ng-container *ngTemplateOutlet="endTemplate(); context: { $implicit: nextSlot }" /></div>
  `,
})
export class InfiniteScroll implements OnInit {
  /** The scroll prop's name. */
  readonly data = input.required<string>()
  /** Pixels before an end comes into view at which its page starts loading. */
  readonly buffer = input(0)
  readonly manual = input(false)
  /** Turns manual after this many pages have loaded (0: never). */
  readonly manualAfter = input(0)
  readonly preserveUrl = input(false)
  readonly reverse = input(false)
  /** Scrolls to the end at the start (by default, in reverse mode). */
  readonly autoScroll = input<boolean>()
  readonly onlyNext = input(false)
  readonly onlyPrevious = input(false)
  /** Options of the reloads that fetch a page. */
  readonly params = input<ReloadOptions>({})
  /** Elements (or CSS selectors) to use as the triggers and the items container instead of its own. */
  readonly startElement = input<string | HTMLElement>()
  readonly endElement = input<string | HTMLElement>()
  readonly itemsElement = input<string | HTMLElement>()

  readonly loadingPrevious = signal(false)
  readonly loadingNext = signal(false)
  readonly loading = computed(() => this.loadingPrevious() || this.loadingNext())
  private readonly requestCount = signal(0)
  private readonly previousPage = signal(false)
  private readonly nextPage = signal(false)
  private readonly manualMode = computed(() => this.manual() || (this.manualAfter() > 0 && this.requestCount() >= this.manualAfter()))
  private instance: UseInfiniteScrollProps | undefined

  private readonly previous = contentChild(InfiniteScrollPrevious)
  private readonly next = contentChild(InfiniteScrollNext)
  private readonly loadingTemplate = contentChild(InfiniteScrollLoading)
  private readonly start = viewChild.required<ElementRef<HTMLElement>>('start')
  private readonly end = viewChild.required<ElementRef<HTMLElement>>('end')
  private readonly items = viewChild.required<ElementRef<HTMLElement>>('items')
  private readonly page = usePage()

  protected readonly startTemplate = computed(() => this.previous()?.template ?? (this.loadingPrevious() ? this.loadingTemplate()?.template : undefined) ?? null)
  protected readonly endTemplate = computed(() => this.next()?.template ?? (this.loadingNext() ? this.loadingTemplate()?.template : undefined) ?? null)
  protected readonly previousSlot = this.slot(true)
  protected readonly nextSlot = this.slot(false)

  constructor() {
    afterNextRender(() => this.setup())
    effect(() => {
      const manual = this.manualMode()
      if (this.instance === undefined) return
      if (manual) this.instance.elementManager.disableTriggers()
      else this.instance.elementManager.enableTriggers()
    })
    inject(DestroyRef).onDestroy(() => this.instance?.flush())
  }

  ngOnInit(): void {
    const scrollProp = (this.page() as unknown as { scrollProps?: Record<string, { previousPage?: unknown; nextPage?: unknown }> }).scrollProps?.[this.data()]
    this.previousPage.set(Boolean(scrollProp?.previousPage))
    this.nextPage.set(Boolean(scrollProp?.nextPage))
  }

  fetchNext(options?: ReloadOptions): void {
    this.instance?.dataManager.fetchNext(options)
  }

  fetchPrevious(options?: ReloadOptions): void {
    this.instance?.dataManager.fetchPrevious(options)
  }

  hasNext(): boolean {
    return this.nextPage()
  }

  hasPrevious(): boolean {
    return this.previousPage()
  }

  private setup(): void {
    const start = resolveElement(this.startElement(), this.start().nativeElement)
    const end = resolveElement(this.endElement(), this.end().nativeElement)
    const items = resolveElement(this.itemsElement(), this.items().nativeElement)
    if (this.reverse()) {
      // Newest at the bottom: the next page's trigger goes first, the previous page's last.
      const host = this.items().nativeElement.parentElement!
      host.insertBefore(this.end().nativeElement, this.items().nativeElement)
      host.append(this.start().nativeElement)
    }
    const scrollableParent = getScrollableParent(items)
    const sync = (instance: UseInfiniteScrollProps) => {
      this.requestCount.set(instance.dataManager.getRequestCount())
      this.previousPage.set(instance.dataManager.hasPrevious())
      this.nextPage.set(instance.dataManager.hasNext())
    }
    const instance: UseInfiniteScrollProps = useInfiniteScroll({
      getPropName: () => this.data(),
      inReverseMode: () => this.reverse(),
      shouldFetchNext: () => !this.onlyPrevious(),
      shouldFetchPrevious: () => !this.onlyNext(),
      shouldPreserveUrl: () => this.preserveUrl(),
      getReloadOptions: () => this.params(),
      getTriggerMargin: () => this.buffer(),
      getStartElement: () => start,
      getEndElement: () => end,
      getItemsElement: () => items,
      getScrollableParent: () => scrollableParent,
      onBeforePreviousRequest: () => this.loadingPrevious.set(true),
      onBeforeNextRequest: () => this.loadingNext.set(true),
      onCompletePreviousRequest: ({ completed }) => {
        this.loadingPrevious.set(false)
        if (completed) sync(instance)
      },
      onCompleteNextRequest: ({ completed }) => {
        this.loadingNext.set(false)
        if (completed) sync(instance)
      },
      onDataReset: () => sync(instance),
    })
    this.instance = instance
    sync(instance)
    instance.elementManager.setupObservers()
    instance.elementManager.processServerLoadedElements(instance.dataManager.getLastLoadedPage())
    if (!this.manualMode()) instance.elementManager.enableTriggers()
    if (this.autoScroll() ?? this.reverse()) {
      const target = scrollableParent ?? document.documentElement
      target.scrollTo({ top: target.scrollHeight, behavior: 'instant' })
    }
  }

  /** One end's slot state, read through signals so the templates follow it. */
  private slot(previous: boolean): InfiniteScrollActionSlotProps {
    const { loadingPrevious, loadingNext, previousPage, nextPage, manualMode, onlyNext, onlyPrevious } = this
    const auto = () => !manualMode() && (previous ? !onlyNext() : !onlyPrevious())
    return {
      get loading() {
        return previous ? loadingPrevious() : loadingNext()
      },
      fetch: () => (previous ? this.fetchPrevious() : this.fetchNext()),
      get autoMode() {
        return auto()
      },
      get manualMode() {
        return !auto()
      },
      get hasMore() {
        return previous ? previousPage() : nextPage()
      },
      get hasPrevious() {
        return previousPage()
      },
      get hasNext() {
        return nextPage()
      },
      get loadingPrevious() {
        return loadingPrevious()
      },
      get loadingNext() {
        return loadingNext()
      },
    }
  }
}
