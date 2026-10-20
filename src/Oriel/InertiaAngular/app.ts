import { type ApplicationRef, DOCUMENT, type EnvironmentProviders, inject, type Provider, provideZonelessChangeDetection, signal } from '@angular/core'
import { createApplication, Title } from '@angular/platform-browser'
import { config, createHeadManager, getInitialPageFromDOM, router, setupProgress, type CreateInertiaAppOptions, type Page, type ProgressOptions } from '@inertiajs/core'
import { INERTIA_APP, InertiaAppComponent } from './app.component.js'
import { INERTIA_HEAD } from './head.component.js'
import { INERTIA_PAGE } from './page.js'
import type { PageComponent, PageModule, PageResolver } from './types.js'

type CoreOptions = CreateInertiaAppOptions<PageResolver, never, never, Record<never, never>>

export interface InertiaAppOptions {
  /** Finds a page component by name. Leave it out when the Oriel Vite plugin's `pages` shorthand writes it. */
  resolve?: PageResolver
  /** The pages directory for the Vite plugin, which turns it into `resolve` (default `./pages`). */
  pages?: CoreOptions['pages']
  /** The element to mount on, and the page script's `data-page` value (default `app`). */
  id?: string
  /** Application-wide providers (provideHttpClient(), your services, …). Zoneless change detection is always on. */
  providers?: Array<Provider | EnvironmentProviders>
  /** The first page, instead of reading the page script. */
  page?: Page
  /** The progress bar shown during visits, or false (default: on). */
  progress?: ProgressOptions | false
  /** Inertia defaults (`form.recentlySuccessfulDuration`, `prefetch.cacheFor`, …). */
  defaults?: CoreOptions['defaults']
  /**
   * Formats every title the pages set with Angular's `Title.setTitle()` or `<o-head title>`, like Inertia's title
   * callback: for example `(title) => (title ? title + ' – My App' : 'My App')`. An app's own `Title` provider (in
   * `providers`) replaces this one and turns the callback off for `Title.setTitle()`.
   */
  title?: (title: string) => string
}

/** Angular's Title service, with each title passed through createInertiaApp's `title` callback first. */
class FormattedTitle extends Title {
  constructor(private readonly format: (title: string) => string) {
    super(inject(DOCUMENT))
  }

  override setTitle(title: string): void {
    super.setTitle(this.format(title))
  }
}

const componentOf = (module: PageModule): PageComponent => (typeof module === 'function' ? module : module.default)

/**
 * Starts an Inertia app: reads the first page from `<script data-page="app" type="application/json">`, bootstraps
 * InertiaAppComponent on `#app` with zoneless change detection, and lets the Inertia router swap pages.
 * Resolves to the Angular application (`app.destroy()` unmounts it).
 */
export async function createInertiaApp(options: InertiaAppOptions = {}): Promise<ApplicationRef> {
  const { id = 'app', resolve, providers = [], progress = {}, defaults = {}, title } = options
  if (resolve === undefined) throw new Error('createInertiaApp() needs `resolve`, or `pages` with the Oriel Vite plugin.')
  config.replace(defaults)
  const resolveComponent = async (name: string, page?: Page) => componentOf(await resolve(name, page))
  const initialPage = options.page ?? getInitialPageFromDOM<Page>(id)
  if (initialPage === null) throw new Error(`No Inertia page: <script data-page="${id}" type="application/json"> is missing.`)
  const element = document.getElementById(id)
  if (element === null) throw new Error(`No element with id "${id}" to mount the Inertia app on.`)
  const [initialComponent] = await Promise.all([resolveComponent(initialPage.component, initialPage), router.decryptHistory().catch(() => undefined)])
  const app = await createApplication({
    providers: [
      provideZonelessChangeDetection(),
      { provide: INERTIA_PAGE, useValue: signal<Page>(initialPage) },
      { provide: INERTIA_APP, useValue: { initialComponent, resolveComponent } },
      ...(title === undefined ? [] : [{ provide: Title, useFactory: () => new FormattedTitle(title) }]),
      // Made when the first <o-head> asks for it, so an app without one keeps its title as it is.
      { provide: INERTIA_HEAD, useFactory: () => createHeadManager(false, title ?? ((value: string) => value), () => undefined) },
      ...providers,
    ],
  })
  app.bootstrap(InertiaAppComponent, element)
  if (progress !== false) setupProgress(progress)
  return app
}
