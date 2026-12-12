import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  ConfigRepository,
  ExceptionHandler,
  ViewFactory,
  type Container,
  type HttpRequest,
  type InertiaPage,
  type InertiaResponse,
} from '@orieljs/contracts'
import { isInertiaRequest, optionalSession, requestScope } from './context'
import { ComponentNotFoundError, InertiaError } from './errors'
import { PropsResolver } from './PropsResolver'

type Obj = Record<string, unknown>

/** Session keys inertia-laravel uses (Support\SessionKey). */
export const SessionKey = {
  CLEAR_HISTORY: 'inertia.clear_history',
  PRESERVE_FRAGMENT: 'inertia.preserve_fragment',
  FLASH_DATA: 'inertia.flash_data',
} as const

export type UrlResolver = (request: HttpRequest) => string

/** What the factory hands a response: everything decided before the controller returned. */
export interface ResponseSettings {
  shared: Obj
  rootView: string
  version: () => Promise<string>
  encryptHistory: boolean
  urlResolver?: UrlResolver
  flash: (key: string | Obj, value?: unknown) => void
}

/** Path and query of the request, keeping a trailing slash (inertia-laravel's default URL resolver). */
export function defaultUrl(request: HttpRequest): string {
  // The target as sent, read as a URL on this host (as IncomingRequest reads it), with no web Request made.
  const target = request.source.target
  const url = new URL(`http://localhost${target.startsWith('/') ? target : `/${target}`}`)
  return `${url.pathname}${url.search}`
}

/**
 * An Inertia page response (inertia-laravel's Response). `C` and `P` carry the component name and props type,
 * which the generated page-prop types read back.
 */
export class Response<C extends string = string, P extends Obj = Obj> implements InertiaResponse {
  declare readonly __component?: C
  declare readonly __props?: P
  #props: Obj
  #viewData: Obj = {}
  #rootView: string

  constructor(
    readonly component: C,
    props: P,
    private readonly settings: ResponseSettings,
  ) {
    this.#props = { ...props }
    this.#rootView = settings.rootView
  }

  with(key: string | Obj, value?: unknown): this {
    if (typeof key === 'string') this.#props[key] = value
    else Object.assign(this.#props, key)
    return this
  }

  withViewData(key: string | Obj, value?: unknown): this {
    if (typeof key === 'string') this.#viewData[key] = value
    else Object.assign(this.#viewData, key)
    return this
  }

  rootView(view: string): this {
    this.#rootView = view
    return this
  }

  flash(key: string | Obj, value?: unknown): this {
    this.settings.flash(key, value)
    return this
  }

  /** The page object for this request. */
  async toPage(request: HttpRequest): Promise<InertiaPage> {
    const scope = requestScope()
    this.#ensurePageExists(scope)
    const resolver = new PropsResolver(request, this.component, {
      exposeSharedPropKeys: this.#config(scope, 'inertia.expose_shared_prop_keys', true),
      report: async (error) => {
        if (scope?.bound(ExceptionHandler)) await scope.make(ExceptionHandler).report(error)
      },
    })
    const { props, metadata } = await resolver.resolve(this.settings.shared, this.#props)
    const session = optionalSession()
    const clearHistory = session?.pull<boolean>(SessionKey.CLEAR_HISTORY, false) === true
    const preserveFragment = session?.pull<boolean>(SessionKey.PRESERVE_FRAGMENT, false) === true
    const flash = session?.pull<Obj | undefined>(SessionKey.FLASH_DATA, undefined)

    const page: InertiaPage = {
      component: this.component,
      props,
      url: (this.settings.urlResolver ?? defaultUrl)(request),
      version: await this.settings.version(),
      ...metadata,
    }
    if (clearHistory) page.clearHistory = true
    if (this.settings.encryptHistory) page.encryptHistory = true
    if (flash !== undefined && flash !== null && Object.keys(flash).length > 0) page.flash = flash
    if (preserveFragment) page.preserveFragment = true
    return page
  }

  async toResponse(request: unknown): Promise<globalThis.Response> {
    const http = request as HttpRequest
    if (typeof http?.header !== 'function') throw new InertiaError('An Inertia response needs the HttpRequest.')
    const page = await this.toPage(http)
    if (isInertiaRequest(http)) {
      return new globalThis.Response(JSON.stringify(page), {
        status: 200,
        headers: { 'content-type': 'application/json', 'X-Inertia': 'true' },
      })
    }
    const scope = requestScope()
    if (scope === undefined || !scope.bound(ViewFactory)) {
      throw new InertiaError(`Cannot render the Inertia root view [${this.#rootView}]: no ViewFactory is bound.`)
    }
    const html = await scope.make(ViewFactory).make(this.#rootView, { ...this.#viewData, page }).render()
    return new globalThis.Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }

  /** inertia.pages.ensure_pages_exist: the component must exist under one of the page paths. */
  #ensurePageExists(scope: Container | undefined): void {
    if (!this.#config(scope, 'inertia.pages.ensure_pages_exist', false)) return
    const paths = this.#config<string[]>(scope, 'inertia.pages.paths', [])
    const extensions = this.#config<string[]>(scope, 'inertia.pages.extensions', [])
    if (!pageExists(this.component, paths, extensions)) throw new ComponentNotFoundError(this.component)
  }

  #config<T>(scope: Container | undefined, key: string, fallback: T): T {
    return scope?.bound(ConfigRepository) ? scope.make(ConfigRepository).get<T>(key, fallback) : fallback
  }
}

/**
 * The pages under the page paths, named as inertia() takes them ('Posts/Show'), sorted by name; a page in two paths is
 * listed once, from the first. A file takes its longest matching extension, so `Show.component.ts` is 'Show'.
 */
export function pageNames(paths: string[], extensions: string[]): Array<{ name: string; file: string }> {
  const byLength = [...extensions].sort((a, b) => b.length - a.length)
  const pages = new Map<string, string>()
  for (const path of paths) {
    if (!existsSync(path)) continue
    for (const entry of readdirSync(path, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name)
      const extension = byLength.find((candidate) => entry.name.endsWith(`.${candidate}`))
      if (extension === undefined) continue
      const name = relative(path, file).slice(0, -(extension.length + 1)).split(sep).join('/')
      if (!pages.has(name)) pages.set(name, file)
    }
  }
  return [...pages].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, file]) => ({ name, file }))
}

/** Is there a file for `component` ('Posts/Index') under a page path, with one of the extensions? */
export function pageExists(component: string, paths: string[], extensions: string[]): boolean {
  return paths.some((path) => extensions.some((extension) => existsSync(join(path, `${component}.${extension}`))))
}
