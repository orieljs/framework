import { existsSync, readFileSync } from 'node:fs'
import {
  ConfigRepository,
  EventDispatcher,
  type Application,
  type HttpRequest,
  type InertiaPage,
  type InertiaSsrGateway,
  type InertiaSsrResponse,
} from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { currentRequest, requestScope } from '../context'
import { SsrError } from '../errors'
import { isExcludedFromSsr } from './requests'

/** Why an SSR render failed (inertia-laravel's SsrRenderFailed event payload). */
export interface SsrFailure {
  page: InertiaPage
  error: string
  type: string
  hint?: string
  browserApi?: string
  stack?: string
  sourceLocation?: string
}

/** The event name dispatched through the EventDispatcher when an SSR render fails. */
export const SSR_RENDER_FAILED = 'inertia.ssr.failed'

/**
 * inertia-laravel's HttpGateway. Production: POST the page to {inertia.ssr.url}/render. While Vite runs hot
 * (public/hot exists): POST to {hot url}/__inertia_ssr, which @inertiajs/vite serves. Any failure falls back to
 * client-side rendering (undefined), unless inertia.ssr.throw_on_error is on.
 */
export class HttpGateway implements InertiaSsrGateway {
  #disabled: boolean | (() => boolean) | undefined
  readonly #except: string[] = []

  constructor(protected readonly app: Application) {}

  disable(condition: boolean | (() => boolean) = true): void {
    this.#disabled = condition
  }

  /** Paths (wildcards allowed) never rendered on the server. */
  except(paths: string | string[]): void {
    this.#except.push(...[paths].flat())
  }

  async dispatch(page: InertiaPage): Promise<InertiaSsrResponse | undefined> {
    if (!this.enabled(currentRequest())) return undefined
    const hot = this.hotUrl()
    if (hot === undefined && this.#config('inertia.ssr.ensure_bundle_exists', true) && this.bundle() === undefined) return undefined
    const url = hot === undefined ? `${this.productionUrl()}/render` : `${hot}/__inertia_ssr`
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(page),
        signal: this.#signal(),
      })
      const data = (await response.json().catch(() => null)) as Partial<{ head: string[]; body: string }> & Record<string, unknown> | null
      if (!response.ok) {
        await this.#failed({ page, error: String(data?.error ?? `SSR server responded with ${response.status}`), type: String(data?.type ?? 'render'), ...details(data) })
        return undefined
      }
      if (data === null) return undefined
      return { head: (data.head ?? []).join('\n'), body: data.body ?? '' }
    } catch (error) {
      if (error instanceof SsrError) throw error
      await this.#failed({ page, error: error instanceof Error ? error.message : String(error), type: 'connection' })
      return undefined
    }
  }

  /** GET {inertia.ssr.url}/health: any 2xx is healthy. */
  async isHealthy(): Promise<boolean> {
    try {
      return (await fetch(`${this.productionUrl()}/health`, { signal: this.#signal() })).ok
    } catch {
      return false
    }
  }

  productionUrl(): string {
    return this.#config('inertia.ssr.url', 'http://127.0.0.1:13714').replace(/\/+$/, '')
  }

  /** inertia.ssr.hot_url, else the Vite dev server URL in public/hot; undefined when Vite isn't running. */
  hotUrl(): string | undefined {
    const hotFile = this.app.publicPath('hot')
    if (!existsSync(hotFile)) return undefined
    const configured = this.#config<string | null>('inertia.ssr.hot_url', null)
    const url = configured !== null && configured !== '' ? configured : readFileSync(hotFile, 'utf8')
    return url.trim().replace(/\/+$/, '')
  }

  /** inertia.ssr.bundle, else bootstrap/ssr/{ssr,app}.{js,mjs}, else public/js/{ssr,app}.js (BundleDetector). */
  bundle(): string | undefined {
    const configured = this.#config<string | null>('inertia.ssr.bundle', null)
    const candidates = [
      configured,
      this.app.basePath('bootstrap/ssr/ssr.js'),
      this.app.basePath('bootstrap/ssr/app.js'),
      this.app.basePath('bootstrap/ssr/ssr.mjs'),
      this.app.basePath('bootstrap/ssr/app.mjs'),
      this.app.publicPath('js/ssr.js'),
      this.app.publicPath('js/app.js'),
    ]
    return candidates.find((path): path is string => typeof path === 'string' && path !== '' && existsSync(path))
  }

  enabled(request: HttpRequest | undefined): boolean {
    const disabled = this.#disabled
    const enabled = disabled !== undefined ? !(typeof disabled === 'function' ? disabled() : disabled) : this.#config('inertia.ssr.enabled', true)
    if (!enabled) return false
    if (request === undefined) return true
    if (isExcludedFromSsr(request)) return false
    return !this.#except.some((pattern) => {
      const trimmed = pattern === '/' ? pattern : pattern.replace(/^\/+|\/+$/g, '')
      return Str.is(trimmed, request.fullUrl()) || request.is(trimmed)
    })
  }

  async #failed(failure: SsrFailure): Promise<void> {
    const scope = requestScope() ?? this.app
    if (scope.bound(EventDispatcher)) await scope.make(EventDispatcher).dispatch(SSR_RENDER_FAILED, [failure])
    if (this.#config('inertia.ssr.throw_on_error', false)) throw new SsrError(`SSR render failed: ${failure.error}`)
  }

  #signal(): AbortSignal | undefined {
    const seconds = this.#config<number | null>('inertia.ssr.timeout', null)
    return typeof seconds === 'number' && seconds > 0 ? AbortSignal.timeout(seconds * 1000) : undefined
  }

  #config<T>(key: string, fallback: T): T {
    return this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository).get<T>(key, fallback) : fallback
  }
}

function details(data: Record<string, unknown> | null): Partial<SsrFailure> {
  const text = (key: string) => (typeof data?.[key] === 'string' ? (data[key] as string) : undefined)
  return { hint: text('hint'), browserApi: text('browserApi'), stack: text('stack'), sourceLocation: text('sourceLocation') }
}
