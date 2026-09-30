import {
  ConfigRepository,
  Redirector,
  type Application,
  type InertiaFactory,
  type PropCallback,
  type RedirectResponse,
} from '@orieljs/contracts'
import { Arr } from '@orieljs/support'
import { currentRequest, isInertiaRequest, optionalSession, requestScope } from './context'
import { Header } from './headers'
import { AlwaysProp, DeferProp, MergeProp, OnceProp, OptionalProp, ScrollProp, type ScrollMetadata } from './props/props'
import type { PropValue } from './props/Prop'
import { Response, SessionKey, type UrlResolver } from './Response'

type Obj = Record<string, unknown>
type VersionResolver = string | null | (() => string | null | Promise<string | null>)

/**
 * inertia-laravel's ResponseFactory. The application holds one (the root): props shared from a service provider
 * and the app-wide settings live there. Each request gets a child (scoped): what the HandleInertiaRequests
 * middleware or a controller shares stays in that request. A child reads through to its root.
 */
export class ResponseFactory implements InertiaFactory {
  #shared: Obj = {}
  #rootView: string | undefined
  #version: VersionResolver | undefined
  #encryptHistory: boolean | undefined
  #urlResolver: UrlResolver | undefined

  constructor(
    protected readonly app: Application,
    private readonly parent?: ResponseFactory,
  ) {}

  /** A per-request child of this (root) factory. */
  forRequest(): ResponseFactory {
    return new ResponseFactory(this.app, this)
  }

  setRootView(view: string): void {
    this.#rootView = view
  }

  getRootView(): string {
    return this.#rootView ?? this.parent?.getRootView() ?? 'app'
  }

  share(key: string | Obj, value?: unknown): void {
    if (typeof key === 'string') Arr.set(this.#shared, key, value)
    else Object.assign(this.#shared, key)
  }

  shareOnce(key: string, callback: PropCallback): OnceProp {
    const prop = new OnceProp(callback)
    this.share(key, prop)
    return prop
  }

  getShared(key?: string, defaultValue?: unknown): unknown {
    const shared = { ...(this.parent?.getShared() as Obj | undefined), ...this.#shared }
    return key === undefined ? shared : Arr.get(shared, key, defaultValue)
  }

  flushShared(): void {
    this.#shared = {}
  }

  version(version: VersionResolver): void {
    this.#version = version
  }

  /** The asset version as a string ('' when there is none), like Laravel's `(string) $version`. */
  async getVersion(): Promise<string> {
    const version = this.#versionResolver()
    const resolved = typeof version === 'function' ? await version() : version
    return resolved === null || resolved === undefined ? '' : String(resolved)
  }

  #versionResolver(): VersionResolver | undefined {
    return this.#version ?? (this.parent === undefined ? undefined : this.parent.#versionResolver())
  }

  #encrypts(): boolean | undefined {
    return this.#encryptHistory ?? (this.parent === undefined ? undefined : this.parent.#encrypts())
  }

  #resolvesUrl(): UrlResolver | undefined {
    return this.#urlResolver ?? (this.parent === undefined ? undefined : this.parent.#resolvesUrl())
  }

  resolveUrlUsing(resolver: UrlResolver | undefined): void {
    this.#urlResolver = resolver
  }

  encryptHistory(encrypt = true): void {
    this.#encryptHistory = encrypt
  }

  clearHistory(): void {
    optionalSession()?.put(SessionKey.CLEAR_HISTORY, true)
  }

  preserveFragment(): void {
    optionalSession()?.put(SessionKey.PRESERVE_FRAGMENT, true)
  }

  optional<T>(callback: PropCallback<T>): OptionalProp<T> {
    return new OptionalProp(callback)
  }

  defer<T>(callback: PropCallback<T>, group = 'default', options: { rescue?: boolean } = {}): DeferProp<T> {
    return new DeferProp(callback, group, options)
  }

  always<T>(value: PropValue<T>): AlwaysProp<T> {
    return new AlwaysProp(value)
  }

  merge<T>(value: PropValue<T>): MergeProp<T> {
    return new MergeProp(value)
  }

  deepMerge<T>(value: PropValue<T>): MergeProp<T> {
    return new MergeProp(value).deepMerge()
  }

  once<T>(callback: PropCallback<T>): OnceProp<T> {
    return new OnceProp(callback)
  }

  scroll<T>(value: PropValue<T>, wrapper = 'data', metadata?: (value: T) => ScrollMetadata): ScrollProp<T> {
    return new ScrollProp(value, wrapper, metadata as ((value: unknown) => ScrollMetadata) | undefined)
  }

  /** Flashes page.flash data for the next Inertia response (stored in the session immediately). */
  flash(key: string | Obj, value?: unknown): this {
    const session = optionalSession()
    if (session === undefined) return this
    const flash = typeof key === 'string' ? { [key]: value } : key
    session.flash(SessionKey.FLASH_DATA, { ...session.get<Obj>(SessionKey.FLASH_DATA, {}), ...flash })
    return this
  }

  back(fallback?: string, status = 302): RedirectResponse {
    const scope = requestScope() ?? this.app
    return scope.make(Redirector).back(fallback, status)
  }

  /** 409 + X-Inertia-Location for Inertia requests (the client does a full visit), a plain 302 otherwise. */
  location(url: string): globalThis.Response {
    const request = currentRequest()
    if (request !== undefined && isInertiaRequest(request)) {
      return new globalThis.Response(null, { status: 409, headers: { [Header.LOCATION]: url } })
    }
    return new globalThis.Response(null, { status: 302, headers: { Location: url } })
  }

  render<C extends string, P extends Obj = Record<never, never>>(component: C, props: P = {} as P): Response<C, P> {
    const config = this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository) : undefined
    return new Response(component, props, {
      shared: this.getShared() as Obj,
      rootView: this.getRootView(),
      version: () => this.getVersion(),
      encryptHistory: this.#encrypts() ?? config?.get<boolean>('inertia.history.encrypt', false) ?? false,
      urlResolver: this.#resolvesUrl(),
      flash: (key, value) => void this.flash(key, value),
    })
  }
}
