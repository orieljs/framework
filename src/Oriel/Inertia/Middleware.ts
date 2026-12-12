import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import {
  Application,
  ConfigRepository,
  Container,
  InertiaFactory,
  Redirector,
  type HttpRequest,
  type Middleware,
  type Next,
  type PropCallback,
  type Session,
} from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { isInertiaRequest, isPrefetch, isRedirect, optionalSession, rebuild } from './context'
import { Header } from './headers'
import { AlwaysProp, OnceProp } from './props/props'
import { SessionKey, type UrlResolver } from './Response'
import type { ResponseFactory } from './ResponseFactory'
import { withoutSsr } from './ssr/requests'

/** Flat field → first message (or every message with withAllErrors), or bag → fields when named bags are used. */
export type ValidationErrors = Record<string, string | string[]> | Record<string, Record<string, string | string[]>>

/**
 * inertia-laravel's Middleware, the base of the app's HandleInertiaRequests (add it to the `web` group). It shares
 * the validation errors and your share() props, sets the asset version and root view, and turns responses into
 * what the Inertia client expects: Vary, 409 on a version change, 303 after PUT/PATCH/DELETE, back() for empty
 * responses and 409 + X-Inertia-Redirect for redirects with a #fragment.
 */
export class InertiaMiddleware implements Middleware {
  /** The root view rendered on the first visit: resources/views/app.tsx. */
  protected rootViewName = 'app'
  /** Send every message per field instead of the first one. */
  protected withAllErrors = false
  /** Paths (wildcards allowed) rendered without SSR. */
  protected withoutSsr: string[] = []

  protected readonly container = inject(Container)

  /** The asset version: a hash of app.asset_url, else of public/build/manifest.json, else none. */
  async version(_request: HttpRequest): Promise<string | null> {
    const config = this.container.bound(ConfigRepository) ? this.container.make(ConfigRepository) : undefined
    const assetUrl = config?.get<string | null>('app.asset_url', null)
    if (typeof assetUrl === 'string' && assetUrl !== '') return md5(assetUrl)
    const app = this.container.make(Application)
    const manifest = app.publicPath('build/manifest.json')
    return existsSync(manifest) ? md5(readFileSync(manifest)) : null
  }

  /** Props shared with every page. Override and spread `await super.share(request)` into your own. */
  async share(request: HttpRequest): Promise<{ errors: AlwaysProp<ValidationErrors> }> {
    return { errors: new AlwaysProp(this.resolveValidationErrors(request)) }
  }

  /** Shared once props: sent on the first visit, then kept by the client. */
  async shareOnce(_request: HttpRequest): Promise<Record<string, OnceProp | PropCallback>> {
    return {}
  }

  rootView(_request: HttpRequest): string {
    return this.rootViewName
  }

  /** How page.url is built; undefined keeps the default (path + query). */
  urlResolver(): UrlResolver | undefined {
    return undefined
  }

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const inertia = this.container.make(InertiaFactory) as ResponseFactory
    inertia.version(() => this.version(request))
    inertia.share(await this.share(request))
    for (const [key, value] of Object.entries(await this.shareOnce(request))) {
      if (value instanceof OnceProp) inertia.share(key, value)
      else inertia.shareOnce(key, value)
    }
    inertia.setRootView(this.rootView(request))
    const resolver = this.urlResolver()
    if (resolver !== undefined) inertia.resolveUrlUsing(resolver)
    if (this.withoutSsr.length > 0) withoutSsr(request, this.withoutSsr)

    let response = await next(request)
    // Added to what Vary lists already (the precognitive middleware's Precognition), not in its place.
    const vary = (response.headers.get('Vary') ?? '').split(',').map((value) => value.trim()).filter((value) => value !== '' && value !== 'X-Inertia')
    response = rebuild(response, { headers: { Vary: [...vary, 'X-Inertia'].join(', ') } })
    const redirect = isRedirect(response)
    const session = optionalSession()
    if (redirect && session !== undefined) this.reflash(session)
    if (!isInertiaRequest(request)) return response

    if (session !== undefined && this.shouldStoreCurrentUrl(request, response)) session.setPreviousUrl(request.fullUrl())
    if (request.method() === 'GET' && request.header(Header.VERSION, '') !== (await inertia.getVersion())) {
      response = HttpResponse.from(await this.onVersionChange(request, response))
    }
    if (isEmpty(response)) response = HttpResponse.from(await this.onEmptyResponse(request, response))
    if (response.status === 302 && ['PUT', 'PATCH', 'DELETE'].includes(request.method())) response = rebuild(response, { status: 303 })
    if (redirect && (response.headers.get('Location') ?? '').includes('#') && !isPrefetch(request)) {
      response = HttpResponse.from(await this.onRedirectWithFragment(request, response))
    }
    return response
  }

  /** The session's flashed errors ({ [bag]: { field: string[] } }), shaped for the client. */
  resolveValidationErrors(request: HttpRequest): ValidationErrors {
    const flashed = optionalSession()?.get<Record<string, Record<string, string[]>> | undefined>('errors', undefined)
    if (flashed === undefined || flashed === null || typeof flashed !== 'object') return {}
    const bags = Object.fromEntries(
      Object.entries(flashed).map(([bag, fields]) => [
        bag,
        Object.fromEntries(
          Object.entries(fields ?? {}).map(([field, messages]) => {
            const list = Array.isArray(messages) ? messages.map(String) : [String(messages)]
            return [field, this.withAllErrors ? list : list[0] ?? '']
          }),
        ),
      ]),
    ) as Record<string, Record<string, string | string[]>>
    const errorBag = request.header(Header.ERROR_BAG)
    if (bags.default !== undefined && errorBag !== undefined && errorBag !== '') return { [errorBag]: bags.default }
    if (bags.default !== undefined) return bags.default
    return bags
  }

  /** inertia.store_previous_url: Inertia GET visits (not prefetches or same-page partial reloads) become previous(). */
  shouldStoreCurrentUrl(request: HttpRequest, _response: HttpResponse): boolean {
    const config = this.container.bound(ConfigRepository) ? this.container.make(ConfigRepository) : undefined
    if (config?.get<boolean>('inertia.store_previous_url', false) !== true) return false
    if (request.method() !== 'GET' || !request.ajax() || isPrefetch(request)) return false
    const partial = request.header(Header.PARTIAL_COMPONENT)
    return partial === undefined || partial === ''
  }

  async onEmptyResponse(request: HttpRequest, _response: HttpResponse): Promise<HttpResponse | Response> {
    return this.container.make(Redirector).back().toResponse(request)
  }

  async onRedirectWithFragment(_request: HttpRequest, response: HttpResponse): Promise<HttpResponse | Response> {
    return new HttpResponse(null, { status: 409, headers: { [Header.REDIRECT]: response.headers.get('Location') ?? '' } })
  }

  async onVersionChange(request: HttpRequest, _response: HttpResponse): Promise<HttpResponse | Response> {
    optionalSession()?.reflash()
    const inertia = this.container.make(InertiaFactory)
    const response = inertia.location(request.fullUrl())
    return rebuild(response, { headers: { [Header.VERSION]: await inertia.getVersion() } })
  }

  /** Keeps Inertia flash data for the page the redirect leads to. */
  protected reflash(session: Session): void {
    const flashed = session.get<Record<string, unknown> | undefined>(SessionKey.FLASH_DATA, undefined)
    if (flashed !== undefined && flashed !== null && Object.keys(flashed).length > 0) session.flash(SessionKey.FLASH_DATA, flashed)
  }
}

/** An empty 200 (Laravel), or a 204 (what Oriel's router returns when an action returns nothing). */
function isEmpty(response: HttpResponse): boolean {
  if (response.status === 204) return true
  return response.status === 200 && (response.content === null || response.headers.get('content-length') === '0')
}

function md5(value: string | Buffer): string {
  return createHash('md5').update(value).digest('hex')
}
