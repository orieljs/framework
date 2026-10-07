import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  createComponent,
  DOCUMENT,
  EnvironmentInjector,
  ErrorHandler,
  inject,
  InjectionToken,
  type OnDestroy,
  type OnInit,
  reflectComponentType,
  type Type,
  viewChild,
  ViewContainerRef,
} from '@angular/core'
import { router, type Page } from '@inertiajs/core'
import { INERTIA_PAGE } from './page.js'
import type { LayoutComponent, PageComponent } from './types.js'

/** What createInertiaApp() hands its root component. */
export interface InertiaAppConfig {
  readonly initialComponent: PageComponent
  readonly resolveComponent: (name: string, page?: Page) => Promise<PageComponent>
}
export const INERTIA_APP = new InjectionToken<InertiaAppConfig>('@orieljs/inertia-angular app')

interface Rendered {
  readonly type: Type<unknown>
  readonly ref: ComponentRef<unknown>
  /** The inputs currently set from a page prop. */
  readonly fromProps: Set<string>
  /** Layouts only: the node their `<ng-content />` projects; the next layout or the page goes before it. */
  readonly anchor?: Comment
}

function layoutsOf(page: PageComponent): readonly LayoutComponent[] {
  if (page.layout === undefined) return []
  return Array.isArray(page.layout) ? page.layout : [page.layout as LayoutComponent]
}

/**
 * Sets the inputs the component declares from the page props; props it doesn't declare are not passed. An input
 * without a prop keeps its declared default, but a prop that disappears on a later visit sets its input to
 * `undefined`: Angular can't restore the input's declared default.
 */
function setInputs(rendered: Rendered, props: Record<string, unknown>): void {
  for (const { templateName } of reflectComponentType(rendered.type)?.inputs ?? []) {
    if (Object.hasOwn(props, templateName)) {
      rendered.ref.setInput(templateName, props[templateName])
      rendered.fromProps.add(templateName)
    } else if (rendered.fromProps.has(templateName)) {
      rendered.ref.setInput(templateName, undefined)
      rendered.fromProps.delete(templateName)
    }
  }
}

/**
 * The root of an Inertia app: renders the current page (and its persistent layouts) and swaps it when the router
 * visits another page. A visit with preserveState to the same component keeps the instance and updates its inputs;
 * any other visit creates a new instance. Layouts shared with the previous page are kept.
 *
 * Bootstrap it with createInertiaApp(), which provides the internal app config and the INERTIA_PAGE signal it injects.
 * It is exported for typing, e.g. to find it in `ApplicationRef.components`.
 */
@Component({
  selector: 'o-inertia-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-container #outlet />',
})
export class InertiaAppComponent implements OnInit, OnDestroy {
  private readonly config = inject(INERTIA_APP)
  private readonly page = inject(INERTIA_PAGE)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(EnvironmentInjector)
  private readonly appRef = inject(ApplicationRef)
  private readonly errorHandler = inject(ErrorHandler)
  private readonly outlet = viewChild.required('outlet', { read: ViewContainerRef })
  private layouts: Rendered[] = []
  private current: Rendered | undefined

  ngOnInit(): void {
    const initialPage = this.page()
    this.render(this.config.initialComponent, initialPage, false)
    router.init({
      initialPage,
      resolveComponent: this.config.resolveComponent,
      // Renders now: after the swap the router fires `navigate`, runs the visit callbacks and saves scroll positions.
      swapComponent: async ({ component, page, preserveState }) => {
        this.render(component as PageComponent, page, preserveState)
        // A page whose template throws goes to the ErrorHandler, like any change detection error; the visit completes.
        try {
          this.appRef.tick()
        } catch (error) {
          this.errorHandler.handleError(error)
        }
      },
      onFlash: (flash) => this.page.update((page) => ({ ...page, flash })),
    })
  }

  ngOnDestroy(): void {
    this.clear(0)
  }

  private render(component: PageComponent, page: Page, preserveState: boolean): void {
    this.page.set({ ...page, flash: page.flash ?? {} })
    const props = page.props as Record<string, unknown>
    if (preserveState && this.current?.type === component) {
      for (const rendered of [...this.layouts, this.current]) setInputs(rendered, props)
      return
    }
    const layouts = layoutsOf(component)
    let kept = 0
    while (kept < layouts.length && kept < this.layouts.length && this.layouts[kept]!.type === layouts[kept]) kept++
    this.clear(kept)
    for (const layout of this.layouts) setInputs(layout, props)
    for (const layout of layouts.slice(kept)) this.layouts.push(this.create(layout, props, true))
    this.current = this.create(component, props, false)
  }

  /** Destroys the page and every layout from `index` inward. */
  private clear(index: number): void {
    const removed = [...(this.current ? [this.current] : []), ...this.layouts.splice(index).reverse()]
    this.current = undefined
    for (const { ref } of removed) {
      ref.destroy()
      ;(ref.location.nativeElement as Element).remove()
    }
  }

  private create(type: Type<unknown>, props: Record<string, unknown>, layout: boolean): Rendered {
    const anchor = layout ? this.document.createComment('inertia-page') : undefined
    const projectableNodes = anchor ? [[anchor]] : undefined
    const parent = this.layouts.at(-1)
    let ref: ComponentRef<unknown>
    if (parent === undefined) {
      ref = this.outlet().createComponent(type, { projectableNodes })
    } else {
      ref = createComponent(type, { environmentInjector: this.injector, elementInjector: parent.ref.injector, projectableNodes })
      const into = parent.anchor!.parentNode
      if (into === null) throw new Error(`The layout ${parent.type.name} must render <ng-content /> outside any @if or @for.`)
      into.insertBefore(ref.location.nativeElement as Node, parent.anchor!)
      this.appRef.attachView(ref.hostView)
    }
    const rendered = { type, ref, anchor, fromProps: new Set<string>() }
    setInputs(rendered, props)
    return rendered
  }
}
