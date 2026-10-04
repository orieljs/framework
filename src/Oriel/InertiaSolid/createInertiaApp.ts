import {
  buildSSRBody,
  getInitialPageFromDOM,
  setupProgress,
  type CreateInertiaAppOptions as CoreAppOptions,
  type InertiaAppSSRResponse,
  type Page,
  type ProgressOptions,
} from '@inertiajs/core'
import { createComponent } from 'solid-js'
import { generateHydrationScript, hydrate, isServer, render, renderToString } from 'solid-js/web'
import { App, resolvePage, type InertiaAppProps, type PageResolver } from './App'

/** Renders one page on the server: what the SSR entry exports and `createServer()` serves. */
export type RenderPage = (page: Page) => Promise<InertiaAppSSRResponse>

/** In the browser: unmounts the app. On the server: renders a page (see RenderPage). */
export type InertiaApp = (() => void) | RenderPage

export interface SetupOptions {
  el: HTMLElement
  App: typeof App
  props: InertiaAppProps
}

export interface CreateInertiaAppOptions {
  /** The id of the root element and of the page script (default `app`). */
  id?: string
  /** Finds a page component by name: `(name) => import(`./pages/${name}.tsx`)`. */
  resolve?: PageResolver
  /** The @inertiajs/vite shorthand (`pages: './pages'`), which the plugin turns into `resolve` at build time. */
  pages?: CoreAppOptions<unknown, unknown, unknown, unknown>['pages']
  /** Mounts the app yourself (browser only); return a function that unmounts it. */
  setup?: (options: SetupOptions) => (() => void) | void
  /** Formats every page title. */
  title?: (title: string) => string
  /** The progress bar (core's NProgress-style bar); false turns it off. */
  progress?: ProgressOptions | false
}

/**
 * Starts the Inertia app. In the browser it reads the page script (`<script data-page="app">`), resolves the page
 * and mounts App on `#app` (hydrating server-rendered markup), then resolves to a function that unmounts it. On the
 * server (Solid's server build) it resolves to the page renderer @inertiajs/vite's SSR entry exports.
 */
export async function createInertiaApp(options: CreateInertiaAppOptions = {}): Promise<InertiaApp> {
  const { id = 'app', resolve, setup, title, progress = {} } = options
  if (resolve === undefined) throw new Error('createInertiaApp() needs a `resolve` function (or `pages` with @inertiajs/vite).')
  const resolveComponent = (name: string, page: Page) => resolvePage(resolve, name, page)

  if (isServer) {
    return async (page: Page): Promise<InertiaAppSSRResponse> => {
      let head: string[] = []
      const props: InertiaAppProps = {
        initialPage: page,
        initialComponent: await resolveComponent(page.component, page),
        resolveComponent: (name, next) => resolveComponent(name, next ?? page),
        titleCallback: title,
        onHeadUpdate: (elements) => {
          head = elements
        },
      }
      const html = renderToString(() => createComponent(App, props))
      return { head: [...head, generateHydrationScript()], body: buildSSRBody(id, page, html) }
    }
  }

  const initialPage = getInitialPageFromDOM<Page>(id)
  const el = document.getElementById(id)
  if (initialPage === null || el === null) throw new Error(`No Inertia page found: expected <script data-page="${id}"> and an element with id "${id}".`)
  const props: InertiaAppProps = {
    initialPage,
    initialComponent: await resolveComponent(initialPage.component, initialPage),
    resolveComponent: (name, page) => resolveComponent(name, page ?? initialPage),
    titleCallback: title,
  }
  if (progress !== false) setupProgress(progress)
  if (setup !== undefined) return setup({ el, App, props }) ?? (() => undefined)
  const app = () => createComponent(App, props)
  return el.hasAttribute('data-server-rendered') ? hydrate(app, el) : render(app, el)
}
