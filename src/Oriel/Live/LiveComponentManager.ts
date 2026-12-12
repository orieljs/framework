import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import {
  ClassNames,
  ClassRegistry,
  ConfigRepository,
  CurrentRoute,
  Encrypter,
  HttpRequest,
  Redirector,
  Router,
  Session,
  ViewFactory,
  type Application,
  type Class,
  type Container,
  type LiveEffects,
  type LiveManager,
  type LiveSnapshot,
  type LiveUpdateRequest,
  type LiveUpdateResponse,
  type Token,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Str, HttpResponse } from '@orieljs/support'
import { checksum, verifyChecksum } from './checksum'
import { isComponentClass, stateOf, type Component } from './Component'
import { LiveComponentNotFoundError, CorruptComponentPayloadError, InvalidLiveRequestError, LiveError, MethodNotCallableError, PropertyNotUpdatableError } from './errors'
import { trackFlash } from './flash'
import { assertSameRoot, lazyLoadOf, lazyMode, lazyPayload, placeholderHtml } from './lazy'
import { escapeAttribute, insertAttributesIntoRoot, rootTag } from './html'
import { cachedGetter, computedOf, listenersOf } from './metadata'
import { defaultName } from './naming'
import { PERSISTENT_MIDDLEWARE, persistentPass, throughMiddleware } from './persistent'
import { isArraySlot, isCallable, isUpdatable } from './security'
import { dehydrate, hydrate } from './synthesizers'
import { runUploadCall, UPLOAD_CALLS } from './WithFileUploads'
import { outsidePagination, renderPaginated } from './WithPagination'

type Memo = LiveSnapshot['memo']
type Children = Memo['children']
type Call = { method: string; params: unknown[] }

/** The children rendered so far by the component being rendered, and those it had before (for placeholders). */
interface RenderContext {
  previous: Children
  children: Children
  index: number
}

/** One component after a mount or an update: the live instance (for Live.test), its snapshot, effects and HTML. */
export interface ComponentResult {
  instance: Component
  snapshot: LiveSnapshot
  effects: LiveEffects
  /** The rendered HTML with o:id (and, after a mount, o:snapshot/o:effects); undefined after skipRender(). */
  html?: string
  tag?: string
}

const renderContext = new AsyncLocalStorage<RenderContext>()

/** The root tag of the placeholder a component is loading from (set by its __lazyLoad call, checked by its render). */
const loading = new WeakMap<Component, string>()

/** The page an update belongs to (its memo path and method): components mounted during the update keep it. */
const pageRequest = new AsyncLocalStorage<{ path: string; method: string }>()

/** A binding of the current container, or undefined (scoped bindings throw on the application outside a request). */
function optional<T>(container: Container, token: Token<T>): T | undefined {
  if (!container.bound(token)) return undefined
  try {
    return container.make(token)
  } catch {
    return undefined
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Sets an own enumerable property, even for a key like '__proto__' (an assignment would change the prototype). */
function setOwn<T>(object: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true })
}

async function hook(instance: Component, name: string, ...args: unknown[]): Promise<void> {
  const method = (instance as unknown as Record<string, unknown>)[name]
  if (typeof method === 'function') await (method as (...values: unknown[]) => unknown).apply(instance, args)
}

/** Livewire's update request handling and first render, on Oriel's contracts. */
export class LiveComponentManager implements LiveManager {
  constructor(private readonly app: Application) {}

  /** The request scope when there is one (sessions, the current route), else the application. */
  private container(): Container {
    return currentContainer() ?? this.app
  }

  private registry(): ClassRegistry {
    return this.container().make(ClassRegistry)
  }

  /** Live.component('counter', Counter): registers a component under a name the snapshots use. */
  register(component: Class<unknown>, name?: string): void {
    if (!isComponentClass(component)) throw new LiveError(`[${component.name}] is not a Live component: it must extend Component.`)
    const resolved = name ?? defaultName(component)
    if (resolved === undefined) throw new LiveError('Anonymous component classes need a name: Live.component(name, Class).')
    this.registry().register(component, resolved)
  }

  /** The registered name of a component class, registering it under its kebab-case class name the first time. */
  nameOf(component: Class<Component>): string {
    const registry = this.registry()
    const existing = registry.nameOf(component)
    if (existing !== undefined) return existing
    this.register(component)
    return registry.nameOf(component)!
  }

  resolve(name: string): Class<Component> {
    const registry = this.registry()
    if (!registry.has(name)) throw new LiveComponentNotFoundError(name)
    const cls = registry.resolve(name)
    if (!isComponentClass(cls)) throw new LiveComponentNotFoundError(name)
    return cls
  }

  isLiveRequest(request: HttpRequest): boolean {
    return request.header('X-Oriel-Live') === 'true'
  }

  /** The first render: HTML with o:id, o:snapshot and o:effects on the root element. */
  async mount(component: string | Class<unknown>, params: Record<string, unknown> = {}, key?: string): Promise<string> {
    const context = renderContext.getStore()
    if (context === undefined) return (await this.mountComponent(component, params)).html!
    const childKey = key ?? `lw-${context.index++}`
    // Own keys only: a key taken from data ('constructor', '__proto__') must not find or change Object.prototype.
    const existing = Object.hasOwn(context.previous, childKey) ? context.previous[childKey] : undefined
    if (existing !== undefined) {
      // The child already lives in the browser: a placeholder the client keeps as it is (Livewire's behaviour).
      setOwn(context.children, childKey, existing)
      return `<${existing[0]} o:id="${escapeAttribute(existing[1])}"></${existing[0]}>`
    }
    // Outside the parent's pagination window: the child's boot() reads the request, its mount() and render() its page.
    const result = await outsidePagination(() => this.mountComponent(component, params))
    setOwn(context.children, childKey, [result.tag!, result.snapshot.memo.id])
    return result.html!
  }

  /**
   * Mounts a component: boot(), the params into its properties, mount(params), then its first render. A lazy one
   * (`lazy` in the params, or `static lazy`) renders its placeholder instead and mounts when the browser loads it.
   */
  async mountComponent(component: string | Class<unknown>, embedParams: Record<string, unknown> = {}, existing?: Component): Promise<ComponentResult> {
    const cls = typeof component === 'string' ? this.resolve(component) : (component as Class<Component>)
    if (!isComponentClass(cls)) throw new LiveError(`[${(cls as { name?: string }).name}] is not a Live component: it must extend Component.`)
    const name = this.nameOf(cls)
    const instance = existing ?? this.container().make(cls)
    const state = stateOf(instance)
    state.id = randomBytes(15).toString('base64url')
    state.name = name
    const { lazy: _lazy, ...params } = embedParams
    const lazy = lazyMode(cls as { lazy?: boolean }, embedParams)
    await hook(instance, 'boot')
    if (lazy !== undefined) return this.mountPlaceholder(instance, params, lazy)
    for (const [property, value] of Object.entries(params)) {
      if (Object.hasOwn(instance, property)) (instance as unknown as Record<string, unknown>)[property] = value
    }
    this.prepareComputed(instance)
    const request = optional(this.container(), HttpRequest)
    const page = pageRequest.getStore() ?? { path: request?.path() ?? '', method: request?.method() ?? 'GET' }
    // A WithPagination component's mount() paginates with its page (one given at mount counts), as its render() does.
    await renderPaginated(instance, this.pageUrl(page.path), () => hook(instance, 'mount', params))
    const memo: Memo = { id: state.id, name, path: page.path, method: page.method, children: {}, errors: {} }
    const { html, tag } = await this.render(instance, memo, {})
    const effects = this.effects(instance)
    const listeners = Object.keys(listenersOf(cls))
    if (listeners.length > 0) effects.listeners = listeners
    const snapshot = await this.snapshot(instance, memo)
    const attributes: Record<string, string> = { 'o:snapshot': JSON.stringify(snapshot), 'o:effects': JSON.stringify(effects), 'o:id': state.id }
    return { instance, snapshot, effects, html: insertAttributesIntoRoot(html, attributes), tag }
  }

  /**
   * A lazy component's first render (Livewire's): its placeholder, with the state it has before mount() and the mount
   * params signed for the `__lazyLoad` call the browser makes when it shows it (`o:lazy`, or `o:lazy-on-load`).
   */
  private async mountPlaceholder(instance: Component, params: Record<string, unknown>, lazy: 'intersect' | 'on-load'): Promise<ComponentResult> {
    const state = stateOf(instance)
    const request = optional(this.container(), HttpRequest)
    const page = pageRequest.getStore() ?? { path: request?.path() ?? '', method: request?.method() ?? 'GET' }
    const memo: Memo = { id: state.id, name: state.name, path: page.path, method: page.method, children: {}, errors: {} }
    const html = await placeholderHtml(this.container(), instance, params)
    const tag = rootTag(html, state.name)
    const effects = this.effects(instance)
    const listeners = Object.keys(listenersOf(instance.constructor))
    if (listeners.length > 0) effects.listeners = listeners
    const snapshot = await this.snapshot(instance, memo)
    const payload = lazyPayload(this.key(), this.registry(), { id: state.id, name: state.name, tag, params })
    const attributes: Record<string, string> = {
      'o:snapshot': JSON.stringify(snapshot),
      'o:effects': JSON.stringify(effects),
      'o:id': state.id,
      [lazy === 'on-load' ? 'o:lazy-on-load' : 'o:lazy']: payload,
    }
    return { instance, snapshot, effects, html: insertAttributesIntoRoot(html, attributes), tag }
  }

  /** Applies each component's updates and calls, re-renders it and returns its new snapshot and effects. */
  async update(request: LiveUpdateRequest): Promise<LiveUpdateResponse> {
    const components: LiveUpdateResponse['components'] = []
    for (const component of request.components) {
      const { memo } = this.verify(component.snapshot)
      const result = await pageRequest.run({ path: memo.path, method: memo.method }, () => this.updateComponent(component.snapshot, component.updates, component.calls))
      components.push({ snapshot: JSON.stringify(result.snapshot), effects: result.effects })
    }
    return { components }
  }

  async updateComponent(snapshotJson: string, updates: Record<string, unknown>, calls: Call[]): Promise<ComponentResult> {
    const snapshot = this.verify(snapshotJson)
    // A lazy component's load is checked before anything boots, hydrates or updates.
    const load = await this.lazyLoad(snapshot.memo, updates, calls)
    const cls = this.resolve(snapshot.memo.name)
    const instance = this.container().make(cls)
    const state = stateOf(instance)
    state.id = snapshot.memo.id
    state.name = snapshot.memo.name
    state.errors = { ...snapshot.memo.errors }
    await hook(instance, 'boot')
    const registry = this.registry()
    for (const [property, value] of Object.entries(snapshot.data)) {
      Object.defineProperty(instance, property, { value: await hydrate(value, registry), enumerable: true, writable: true, configurable: true })
    }
    this.prepareComputed(instance)

    const returns: unknown[] = []
    // A WithPagination component's hydrate(), updates and actions paginate with its page, as its render() does: a
    // @Computed paginator an action reads first is cached with that page.
    await renderPaginated(instance, this.pageUrl(snapshot.memo.path), async () => {
      // A lazy component's load mounts it: there is nothing to hydrate yet (Livewire skips hydrate() too).
      if (load === undefined) await hook(instance, 'hydrate')
      try {
        if (load !== undefined) {
          // The placeholder's signed mount params: into the properties, then mount(), as a first mount does.
          for (const [property, value] of Object.entries(load.params)) {
            if (Object.hasOwn(instance, property)) (instance as unknown as Record<string, unknown>)[property] = value
          }
          loading.set(instance, load.tag)
          await hook(instance, 'mount', load.params)
          returns.push(undefined)
        }
        for (const [path, value] of Object.entries(updates)) await this.applyUpdate(instance, path, value)
        for (const call of load === undefined ? calls : []) returns.push(await this.call(instance, call.method, call.params))
      } catch (error) {
        // A failed validate() (or any validation error) stops the remaining calls; the component re-renders with errors.
        const errors = (error as { kind?: unknown; errors?: unknown }).errors
        if ((error as { kind?: unknown }).kind !== 'Validation' || !isRecord(errors)) throw error
        state.errors = { ...(errors as Record<string, string[]>) }
      }
    })

    const memo: Memo = { ...snapshot.memo, children: { ...snapshot.memo.children } }
    const effects = this.effects(instance)
    let html: string | undefined
    let tag: string | undefined
    if (!state.skipRender) {
      ;({ html, tag } = await this.render(instance, memo, snapshot.memo.children))
      const placeholder = loading.get(instance)
      if (placeholder !== undefined) assertSameRoot(state.name, placeholder, tag)
      html = insertAttributesIntoRoot(html, { 'o:id': state.id })
      effects.html = html
    }
    if (calls.length > 0) effects.returns = returns
    return { instance, snapshot: await this.snapshot(instance, memo), effects, html, tag }
  }

  /**
   * The mount params and placeholder tag of a `__lazyLoad` request, or undefined for any other update. The load comes
   * alone (no updates, no other call: the browser sends it in a request of its own) and its payload must be the one
   * signed for this component: anything else is refused as corrupt (a 403) before the component boots.
   */
  private async lazyLoad(memo: Memo, updates: Record<string, unknown>, calls: Call[]): Promise<{ params: Record<string, unknown>; tag: string } | undefined> {
    if (!calls.some((call) => call.method === '__lazyLoad')) return undefined
    if (calls.length !== 1 || Object.keys(updates).length > 0) throw new CorruptComponentPayloadError(memo.name)
    return lazyLoadOf(this.key(), this.registry(), calls[0]!.params[0], { id: memo.id, name: memo.name })
  }

  /**
   * The route action of POST /oriel/live/update. Each component's update runs behind the persistent middleware of the
   * route that rendered its page (Livewire's): `auth`, `verified`, `guest` and `can`, with the page route's parameters
   * bound again. A signed-out tab gets a 401, a revoked ability a 403 and a deleted model a 404, before the component
   * hydrates. When a middleware answers instead (a redirect), that is the response. A key first flashed during the
   * update shows in this response only, unless the update redirects.
   */
  async handle(request: HttpRequest): Promise<LiveUpdateResponse | HttpResponse | Response> {
    if (!this.isLiveRequest(request)) throw new InvalidLiveRequestError('Live update requests need the X-Oriel-Live header.')
    const container = this.container()
    const persistent = optional(container, ConfigRepository)?.get<string[]>('live.persistent_middleware', PERSISTENT_MIDDLEWARE) ?? PERSISTENT_MIDDLEWARE
    const components: LiveUpdateResponse['components'] = []
    const flashed = trackFlash(optional(container, Session))
    for (const component of this.payload(request).components) {
      // The memo is trusted only after its checksum holds.
      const { memo } = this.verify(component.snapshot)
      const pass = persistentPass(container.make(Router), persistent, memo.method, memo.path)
      const update = () => this.updateComponent(component.snapshot, component.updates, component.calls)
      const result = await pageRequest.run({ path: memo.path, method: memo.method }, () =>
        pass === undefined || pass.middleware.length === 0 ? update() : throughMiddleware(container, request, pass, update),
      )
      // A middleware that answered (a redirect to the login page) ends the update with its answer.
      if (HttpResponse.isResponse(result)) return result
      components.push({ snapshot: JSON.stringify(result.snapshot), effects: result.effects })
    }
    // A status flashed by an action shows in this response only, unless a component sends the browser elsewhere.
    flashed(components.some((component) => component.effects.redirect !== undefined))
    return { components }
  }

  /** A full-page component (Route.get('/counter', Counter)): mounted with the route parameters, inside the layout. */
  async page(component: Component): Promise<unknown> {
    const container = this.container()
    const params = { ...(optional(container, CurrentRoute)?.parameters ?? {}) }
    const cls = component.constructor as Class<Component> & { layout?: string; title?: string }
    const result = await this.mountComponent(cls, params, component)
    const redirect = result.effects.redirect
    if (redirect !== undefined) {
      return optional(container, Redirector)?.to(redirect) ?? new Response(null, { status: 302, headers: { Location: redirect } })
    }
    const layout = cls.layout ?? optional(container, ConfigRepository)?.get<string>('live.layout') ?? 'components.layouts.app'
    const html = result.html!
    const data: Record<string, unknown> = { children: { toHtml: () => html } }
    if (cls.title !== undefined) data.title = cls.title
    return container.make(ViewFactory).make(layout, data)
  }

  /** Parses and checks a snapshot: a bad checksum throws before anything is hydrated. */
  private verify(snapshotJson: unknown): LiveSnapshot {
    let snapshot: unknown
    try {
      snapshot = typeof snapshotJson === 'string' ? JSON.parse(snapshotJson) : undefined
    } catch {
      throw new CorruptComponentPayloadError()
    }
    if (!isRecord(snapshot) || !isRecord(snapshot.data) || !isRecord(snapshot.memo)) throw new CorruptComponentPayloadError()
    const memo = snapshot.memo as Partial<Memo>
    const name = typeof memo.name === 'string' ? memo.name : 'unknown'
    const key = this.key()
    let valid: boolean
    try {
      valid = verifyChecksum(key, { data: snapshot.data, memo: snapshot.memo }, snapshot.checksum)
    } catch {
      // A payload the checksum can't be computed over (nested too deep to walk) was never signed by this server.
      valid = false
    }
    if (!valid) throw new CorruptComponentPayloadError(name)
    return snapshot as unknown as LiveSnapshot
  }

  private key(): Uint8Array {
    return this.container().make(Encrypter).getKey()
  }

  /** The request body, read from the raw JSON when the request has it, so TrimStrings can't alter typed values. */
  private payload(request: HttpRequest): LiveUpdateRequest {
    let body: unknown
    try {
      const content = (request as { content?: () => string }).content
      body = typeof content === 'function' ? JSON.parse(content.call(request)) : request.all()
    } catch {
      throw new InvalidLiveRequestError('The Live update request body is not valid JSON.')
    }
    const components = isRecord(body) ? body.components : undefined
    const valid =
      Array.isArray(components) &&
      components.every(
        (component) =>
          isRecord(component) &&
          typeof component.snapshot === 'string' &&
          isRecord(component.updates) &&
          Array.isArray(component.calls) &&
          component.calls.every((call) => isRecord(call) && typeof call.method === 'string' && Array.isArray(call.params)),
      )
    if (!valid) throw new InvalidLiveRequestError('The Live update request body is malformed.')
    return body as unknown as LiveUpdateRequest
  }

  /** Makes every computed getter (static `computed` too) cache its value for the rest of the request. */
  private prepareComputed(instance: Component): void {
    for (const name of computedOf(instance.constructor)) {
      for (let proto = Object.getPrototypeOf(instance) as object | null; proto !== null; proto = Object.getPrototypeOf(proto) as object | null) {
        const getter = Object.getOwnPropertyDescriptor(proto, name)?.get
        if (getter === undefined) continue
        Object.defineProperty(instance, name, { get: cachedGetter(name, getter as (this: object) => unknown), enumerable: false, configurable: true })
        break
      }
    }
  }

  private async applyUpdate(instance: Component, path: string, value: unknown): Promise<void> {
    if (!isUpdatable(instance, path)) throw new PropertyNotUpdatableError(path, stateOf(instance).name)
    const [root, ...rest] = path.split('.') as [string, ...string[]]
    const key = rest.length > 0 ? rest.join('.') : undefined
    const studly = Str.studly(root)
    await hook(instance, 'updating', path, value)
    await hook(instance, `updating${studly}`, value, key)
    const target = instance as unknown as Record<string, unknown>
    if (rest.length === 0) target[root] = value
    else {
      // Arrays are checked again while writing: an updating hook may have changed one since isUpdatable(), and no write
      // (nor a container created on the way) may leave holes.
      const assertSlot = (node: object, segment: string): void => {
        if (Array.isArray(node) && !isArraySlot(node, segment)) throw new PropertyNotUpdatableError(path, stateOf(instance).name)
      }
      let node = target[root] as Record<string, unknown>
      if (!isRecord(node) && !Array.isArray(node)) target[root] = node = {}
      for (const segment of rest.slice(0, -1)) {
        assertSlot(node, segment)
        const next = node[segment]
        node = isRecord(next) || Array.isArray(next) ? (next as Record<string, unknown>) : (node[segment] = {} as Record<string, unknown>)
      }
      const last = rest.at(-1)!
      assertSlot(node, last)
      Object.defineProperty(node, last, { value, enumerable: true, writable: true, configurable: true })
    }
    await hook(instance, 'updated', path, value)
    await hook(instance, `updated${studly}`, value, key)
  }

  /** Runs one call from the browser: a magic action, an event, an upload call, or a public method. Returns its return value. */
  private async call(instance: Component, method: string, params: unknown[]): Promise<unknown> {
    const name = stateOf(instance).name
    switch (method) {
      case '$refresh':
        return undefined
      case '$set':
        return this.applyUpdate(instance, String(params[0]), params[1])
      case '$toggle': {
        const path = String(params[0])
        const current = path.split('.').reduce<unknown>((node, segment) => (isRecord(node) || Array.isArray(node) ? (node as Record<string, unknown>)[segment] : undefined), instance)
        return this.applyUpdate(instance, path, !current)
      }
      case '__dispatch': {
        const [event, detail] = params
        // Own keys only: an event named 'constructor' or '__proto__' must not reach Object.prototype.
        const listeners = listenersOf(instance.constructor)
        for (const listener of Object.hasOwn(listeners, String(event)) ? listeners[String(event)]! : []) {
          if (!isCallable(instance, listener)) throw new MethodNotCallableError(listener, name)
          await (instance as unknown as Record<string, (params: unknown) => unknown>)[listener]!(isRecord(detail) ? detail : {})
        }
        return undefined
      }
    }
    // o:model on a file input: _startUpload, _finishUpload, _uploadErrored, _removeUpload (WithFileUploads only).
    if (UPLOAD_CALLS.has(method)) return runUploadCall(instance, method, params, (path, value) => this.applyUpdate(instance, path, value))
    if (!isCallable(instance, method)) throw new MethodNotCallableError(method, name)
    return (instance as unknown as Record<string, (...args: unknown[]) => unknown>)[method]!(...params)
  }

  /**
   * Renders the component (rendering/rendered hooks, nested children tracked) and checks for a single root. A
   * WithPagination component's page and page URL are what paginate() reads while it renders, as in its mount() and in
   * its update's hooks and actions.
   */
  private async render(instance: Component, memo: Memo, previous: Children): Promise<{ html: string; tag: string }> {
    await hook(instance, 'rendering')
    const context: RenderContext = { previous, children: {}, index: 0 }
    const html = await renderContext.run(context, () =>
      renderPaginated(instance, this.pageUrl(memo.path), async () => {
        const output = await instance.render()
        return typeof output === 'string' ? output : this.container().make(ViewFactory).renderToString(output)
      }),
    )
    await hook(instance, 'rendered', html)
    memo.children = context.children
    // A scrambled build's short class names, in the first render and in every update's HTML.
    const container = this.container()
    const renamed = container.bound(ClassNames) ? container.make(ClassNames).html(html) : html
    return { html: renamed.trim(), tag: rootTag(renamed, memo.name) }
  }

  /** The absolute URL of the page a memo path belongs to, on the current request's origin ('/' + path without one). */
  private pageUrl(path: string): string {
    const relative = `/${path.replace(/^\/+/, '')}`
    const url = optional(this.container(), HttpRequest)?.url()
    try {
      return url === undefined ? relative : new URL(relative, url).href
    } catch {
      return relative
    }
  }

  /** Dispatches, redirects: the effects every response carries. */
  private effects(instance: Component): LiveEffects {
    const state = stateOf(instance)
    const effects: LiveEffects = {}
    if (state.dispatches.length > 0) {
      effects.dispatches = state.dispatches.map(({ name, params, self, to }) => ({
        name,
        params,
        ...(self ? { self } : {}),
        ...(to === undefined ? {} : { to: typeof to === 'string' ? to : this.nameOf(to) }),
      }))
    }
    if (state.redirect !== undefined) effects.redirect = state.redirect
    if (state.redirectUsingNavigate) effects.redirectUsingNavigate = true
    return effects
  }

  /** dehydrate() hook, then the state as snapshot data, the error bag, and the checksum over both. */
  private async snapshot(instance: Component, memo: Memo): Promise<LiveSnapshot> {
    await hook(instance, 'dehydrate')
    const registry = this.registry()
    const data: Record<string, unknown> = {}
    for (const [property, value] of Object.entries(instance)) data[property] = dehydrate(value, registry, `${memo.name}.${property}`)
    const signed = { data, memo: { ...memo, errors: { ...stateOf(instance).errors } } }
    return { ...signed, checksum: checksum(this.key(), signed) }
  }
}
