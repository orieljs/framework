import { createHeadManager, router, type Page } from '@inertiajs/core'
import { batch, createComponent, createMemo, createSignal, mergeProps, untrack, type Component, type JSX } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { isServer } from 'solid-js/web'
import { HeadContext, PageContext } from './context'

// Page and layout props are the page's props, which each page types itself (PageProps<'Posts/Index'>).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = any

/** A persistent layout: it gets the page props, and the page (or the next layout) as `children`. */
export type LayoutComponent = Component<AnyProps>

/** A page component. `Home.layout = AppLayout` (or `[Outer, Inner]`) wraps it in layouts that survive visits. */
export type PageComponent = Component<AnyProps> & { layout?: LayoutComponent | LayoutComponent[] }

/** What a resolver returns: the component, or its module (`{ default, layout? }`, e.g. `import('./pages/Home.tsx')`). */
export type PageModule = PageComponent | { default: PageComponent; layout?: LayoutComponent | LayoutComponent[] }

/** Finds the page component for a name: `(name) => import(`./pages/${name}.tsx`)`. */
export type PageResolver = (name: string, page: Page) => PageModule | Promise<PageModule>

/** A page ready to render: its component and its layouts, outermost first. */
export interface ResolvedPage {
  readonly component: PageComponent
  readonly layouts: readonly LayoutComponent[]
}

/** Resolves a page name to its component and layouts (a module's `layout` export wins over the component's). */
export async function resolvePage(resolve: PageResolver, name: string, page: Page): Promise<ResolvedPage> {
  // Nothing at all for an unknown name too, from a hand-written resolver such as `(name) => pages[name]`.
  const module: PageModule | null | undefined = await resolve(name, page)
  const component = typeof module === 'function' ? module : module?.default
  if (typeof component !== 'function') throw new Error(`The page [${name}] did not resolve to a Solid component.`)
  const layout = (typeof module === 'function' ? undefined : module?.layout) ?? component.layout
  return { component, layouts: layout === undefined ? [] : Array.isArray(layout) ? layout : [layout] }
}

export interface InertiaAppProps {
  initialPage: Page
  initialComponent: ResolvedPage
  resolveComponent: (name: string, page?: Page) => Promise<ResolvedPage>
  /** Formats every page title (`(title) => `${title} - My App``). */
  titleCallback?: (title: string) => string
  /** Receives the head tags on the server (SSR collects them into `head`). */
  onHeadUpdate?: (elements: string[]) => void
}

/**
 * The Inertia root: owns the current page (a store, read through usePage()), lets the router swap pages, and
 * renders the page inside its layouts. A visit to another component, or one without preserveState, remounts the
 * page; layouts that stay the same between two pages are kept, with their state.
 */
export function App(props: InertiaAppProps): JSX.Element {
  // The store gets its own copy: reconcile() updates it in place, and core's page objects (history, prefetch cache)
  // must not change under it.
  const [page, setPage] = createStore<Page>(structuredClone({ ...props.initialPage, flash: props.initialPage.flash ?? {} }))
  const [view, setView] = createSignal<ResolvedPage>(props.initialComponent)
  const titleCallback = props.titleCallback ?? ((title: string) => title)
  const headManager = createHeadManager(isServer, titleCallback, props.onHeadUpdate ?? (() => undefined))

  if (!isServer) {
    router.init<ResolvedPage>({
      initialPage: props.initialPage,
      resolveComponent: props.resolveComponent as never,
      swapComponent: async ({ component, page: next, preserveState }) => {
        batch(() => {
          setPage(reconcile(structuredClone({ ...next, flash: next.flash ?? {} })))
          if (!preserveState || component.component !== view().component) setView(component)
        })
      },
      onFlash: (flash) => setPage('flash', reconcile(structuredClone(flash))),
    })
  }

  // One memo per layout level: a level is rebuilt only when its layout changes, so a shared layout persists.
  // Components get their props as a function source, not as `page.props` itself: reconcile() replaces the props
  // object (instead of merging into it) when the top-level `id` differs, and a held reference would go stale.
  const level = (index: number): JSX.Element => {
    const layout = createMemo(() => view().layouts[index])
    return createMemo(() => {
      const Layout = layout()
      if (Layout === undefined) {
        return createMemo(() => {
          const { component } = view()
          return untrack(() => createComponent(component, mergeProps(() => page.props)))
        }) as unknown as JSX.Element
      }
      // A layout gets the page props and the next level as children.
      const children = { get children() { return level(index + 1) } }
      return untrack(() => createComponent(Layout, mergeProps(() => page.props, children)))
    }) as unknown as JSX.Element
  }

  return createComponent(HeadContext.Provider, {
    value: headManager,
    get children() {
      return createComponent(PageContext.Provider, {
        value: page,
        get children() {
          return level(0)
        },
      })
    },
  })
}
