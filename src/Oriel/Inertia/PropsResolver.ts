import type { HttpRequest, InertiaOnceProp, InertiaScrollProp } from '@orieljs/contracts'
import { Arr } from '@orieljs/support'
import { Header, parseList } from './headers'
import { isProp, ScrollProp } from './props/props'
import type { Prop } from './props/Prop'

type Obj = Record<string, unknown>

/** The page fields the resolver produces next to the props. Empty fields are left out. */
export interface PropsMetadata {
  sharedProps?: string[]
  mergeProps?: string[]
  prependProps?: string[]
  deepMergeProps?: string[]
  matchPropsOn?: string[]
  deferredProps?: Record<string, string[]>
  rescuedProps?: string[]
  scrollProps?: Record<string, InertiaScrollProp>
  onceProps?: Record<string, InertiaOnceProp>
}

export interface PropsResolverOptions {
  /** config('inertia.expose_shared_prop_keys'), default true. */
  exposeSharedPropKeys?: boolean
  /** Reports a rescued deferred prop's error (the exception handler). */
  report?: (error: unknown) => void | Promise<void>
}

/** A plain object or an array: the values PHP calls arrays, which the resolver walks into. */
const isContainer = (value: unknown): value is Obj | unknown[] => {
  if (Array.isArray(value)) return true
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

const entriesOf = (value: Obj | unknown[]): Array<[string, unknown]> =>
  Array.isArray(value) ? value.map((item, index) => [String(index), item]) : Object.entries(value)

/**
 * inertia-laravel's PropsResolver: walks the shared and page props, filters them for partial reloads, skips what
 * the first load must not send (optional, deferred, already-loaded once props), resolves callbacks and toJSON()
 * values, and collects the page metadata (merge, deferred, once, scroll, rescued, shared keys).
 */
export class PropsResolver {
  readonly #isPartial: boolean
  readonly #isInertia: boolean
  readonly #only: string[] | undefined
  readonly #except: string[] | undefined
  readonly #reset: string[]
  readonly #loadedOnce: string[]
  readonly #mergeIntent: string | undefined
  readonly #deferred: Record<string, string[]> = {}
  readonly #rescued: string[] = []
  readonly #merge: string[] = []
  readonly #prepend: string[] = []
  readonly #deepMerge: string[] = []
  readonly #matchOn: string[] = []
  readonly #scroll: Record<string, InertiaScrollProp> = {}
  readonly #once: Record<string, InertiaOnceProp> = {}
  readonly #observed = new WeakSet<object>()
  #sharedKeys: string[] = []

  constructor(
    private readonly request: HttpRequest,
    component: string,
    private readonly options: PropsResolverOptions = {},
  ) {
    this.#isPartial = request.header(Header.PARTIAL_COMPONENT) === component
    const inertia = request.header(Header.INERTIA)
    this.#isInertia = inertia !== undefined && inertia !== '' && inertia !== 'false'
    this.#only = parseList(request.header(Header.PARTIAL_ONLY))
    this.#except = parseList(request.header(Header.PARTIAL_EXCEPT))
    this.#reset = parseList(request.header(Header.RESET)) ?? []
    this.#loadedOnce = parseList(request.header(Header.EXCEPT_ONCE_PROPS)) ?? []
    this.#mergeIntent = request.header(Header.INFINITE_SCROLL_MERGE_INTENT)
  }

  async resolve(shared: Obj, props: Obj): Promise<{ props: Obj; metadata: PropsMetadata }> {
    if (this.options.exposeSharedPropKeys ?? true) {
      this.#sharedKeys = [...new Set(Object.keys(shared).map((key) => key.split('.')[0]!))]
    }
    this.#observePromises(shared)
    this.#observePromises(props)
    const merged = await this.#unpackDotProps({ ...shared, ...props })
    const resolved = (await this.#resolveProps(merged, '', false)) as Obj
    return { props: resolved, metadata: this.#metadata() }
  }

  #metadata(): PropsMetadata {
    const metadata: PropsMetadata = {}
    if (this.#sharedKeys.length > 0) metadata.sharedProps = this.#sharedKeys
    if (this.#merge.length > 0) metadata.mergeProps = this.#merge
    if (this.#prepend.length > 0) metadata.prependProps = this.#prepend
    if (this.#deepMerge.length > 0) metadata.deepMergeProps = this.#deepMerge
    if (this.#matchOn.length > 0) metadata.matchPropsOn = this.#matchOn
    if (Object.keys(this.#deferred).length > 0) metadata.deferredProps = this.#deferred
    if (this.#rescued.length > 0) metadata.rescuedProps = this.#rescued
    if (Object.keys(this.#scroll).length > 0) metadata.scrollProps = this.#scroll
    if (Object.keys(this.#once).length > 0) metadata.onceProps = this.#once
    return metadata
  }

  /**
   * Marks every raw Promise in a container tree as handled. A promise the walk never awaits (filtered out by a
   * partial reload, or after a prop that threw) would otherwise reject unobserved and could end the process.
   * Awaiting the original promise still throws its error where it is used.
   */
  #observePromises(value: unknown): void {
    if (value instanceof Promise) {
      value.catch(() => undefined)
      return
    }
    if (!isContainer(value) || this.#observed.has(value)) return
    this.#observed.add(value)
    for (const [, child] of entriesOf(value)) this.#observePromises(child)
  }

  async #resolveProps(props: Obj | unknown[], prefix: string, parentWasResolved: boolean): Promise<Obj | unknown[]> {
    // Containers returned by callbacks are new: observe their promises before walking them.
    this.#observePromises(props)
    const result: Obj | unknown[] = Array.isArray(props) ? [] : {}
    for (const [key, original] of entriesOf(props)) {
      const path = prefix === '' ? key : `${prefix}.${key}`
      let prop: unknown = original

      // Partial reloads keep only the requested paths; AlwaysProps and children of resolved values bypass this.
      if (!this.#shouldIncludeInPartialResponse(prop, path, parentWasResolved)) continue
      // The first load never runs optional/deferred callbacks, nor once props the client already has.
      if (!this.#isPartial && this.#excludeFromInitialResponse(prop, path)) continue

      let value = await this.#resolveValue(prop, path)
      if (this.#rescued.includes(path)) continue

      // A callback may return a prop type: unwrap it one more level so it takes part in filtering and metadata.
      if (value !== prop && isProp(value)) {
        prop = value
        if (!this.#isPartial && this.#excludeFromInitialResponse(prop, path)) continue
        value = await this.#resolveValue(prop, path)
        if (this.#rescued.includes(path)) continue
      }

      await this.#collectMetadata(prop, path)

      // Containers are walked; the children of a value that wasn't a literal container skip partial filtering.
      const child = isContainer(value) ? await this.#resolveProps(value, path, parentWasResolved || !isContainer(prop)) : value
      if (Array.isArray(result)) result.push(child)
      else result[key] = child
    }
    return result
  }

  #shouldIncludeInPartialResponse(prop: unknown, path: string, parentWasResolved: boolean): boolean {
    if (!this.#isPartial || parentWasResolved || (isProp(prop) && prop.isAlways())) return true
    if (this.#only !== undefined && !this.#matchesOnly(path) && !this.#leadsToOnly(path)) return false
    if (this.#except !== undefined && this.#matchesExcept(path)) return false
    return true
  }

  #excludeFromInitialResponse(prop: unknown, path: string): boolean {
    if (!isProp(prop)) return false
    if (prop.ignoresFirstLoad()) {
      if (prop.shouldDefer() && !this.#wasAlreadyLoadedByClient(prop, path)) this.#collectDeferred(path, prop)
      if (prop.shouldMerge()) this.#collectMerge(path, prop)
      if (prop.shouldResolveOnce()) this.#collectOnce(path, prop)
      return true
    }
    if (prop.shouldDefer()) {
      this.#collectDeferred(path, prop)
      if (prop.shouldMerge()) this.#collectMerge(path, prop)
      return true
    }
    if (this.#isInertia && this.#wasAlreadyLoadedByClient(prop, path)) {
      this.#collectOnce(path, prop)
      return true
    }
    return false
  }

  #wasAlreadyLoadedByClient(prop: Prop, path: string): boolean {
    return prop.shouldResolveOnce() && !prop.shouldBeRefreshed() && this.#loadedOnce.includes(prop.getKey() ?? path)
  }

  /** A resource's response body, else what toJSON() gives, else the object itself. */
  #serialize(value: object): unknown {
    const candidate = value as { toResponseBody?: (request: HttpRequest) => unknown; toJSON?: () => unknown }
    if (typeof candidate.toResponseBody === 'function') return candidate.toResponseBody(this.request)
    if (typeof candidate.toJSON === 'function') return candidate.toJSON()
    return value
  }

  /** Callbacks and prop types run; objects with toJSON() (models, collections, paginators, dates) serialize. */
  async #resolveValue(value: unknown, path: string): Promise<unknown> {
    if (value instanceof ScrollProp) value.configureMergeIntent(this.#mergeIntent)
    const rescue = isProp(value) && value.shouldRescue()
    try {
      let resolved: unknown = value
      if (isProp(resolved)) resolved = await resolved.resolve()
      else if (typeof resolved === 'function') resolved = await (resolved as () => unknown)()
      else if (resolved instanceof Promise) resolved = await resolved
      // An API resource arrives as its response body ({ data, links, meta }), as inertia-laravel sends getData().
      // Then, like JSON.stringify: anything with a toJSON() method (models, collections, paginators, dates) serializes.
      if (!isProp(resolved) && typeof resolved === 'object' && resolved !== null && !Array.isArray(resolved)) {
        resolved = this.#serialize(resolved)
      }
      return resolved
    } catch (error) {
      if (!rescue) throw error
      await this.options.report?.(error)
      this.#rescued.push(path)
      return null
    }
  }

  async #collectMetadata(prop: unknown, path: string): Promise<void> {
    if (!isProp(prop)) return
    if (prop.shouldMerge()) this.#collectMerge(path, prop)
    if (prop instanceof ScrollProp) this.#scroll[path] = { ...(await prop.metadata()), reset: this.#reset.includes(path) }
    if (prop.shouldResolveOnce()) this.#collectOnce(path, prop)
  }

  #collectDeferred(path: string, prop: Prop): void {
    ;(this.#deferred[prop.group()] ??= []).push(path)
  }

  #collectMerge(path: string, prop: Prop): void {
    if (this.#reset.includes(path)) return
    if (this.#isPartial && !this.#isIncludedInPartialMetadata(path)) return
    if (prop.shouldDeepMerge()) this.#deepMerge.push(path)
    else if (prop.appendsAtRoot()) this.#merge.push(path)
    else if (prop.prependsAtRoot()) this.#prepend.push(path)
    else {
      for (const append of prop.appendsAtPaths()) this.#merge.push(`${path}.${append}`)
      for (const prepend of prop.prependsAtPaths()) this.#prepend.push(`${path}.${prepend}`)
    }
    for (const strategy of prop.matchesOn()) this.#matchOn.push(`${path}.${strategy}`)
  }

  #collectOnce(path: string, prop: Prop): void {
    if (!prop.shouldResolveOnce()) return
    if (this.#isPartial && !this.#isIncludedInPartialMetadata(path)) return
    this.#once[prop.getKey() ?? path] = { prop: path, expiresAt: prop.expiresAt() }
  }

  #isIncludedInPartialMetadata(path: string): boolean {
    if (this.#only !== undefined && !this.#matchesOnly(path)) return false
    if (this.#except !== undefined && this.#matchesExcept(path)) return false
    return true
  }

  #matchesOnly(path: string): boolean {
    return this.#only!.some((only) => path === only || path.startsWith(`${only}.`))
  }

  #leadsToOnly(path: string): boolean {
    return this.#only!.some((only) => only.startsWith(`${path}.`))
  }

  #matchesExcept(path: string): boolean {
    return this.#except!.some((except) => path === except || path.startsWith(`${except}.`))
  }

  /** 'auth.user' => value becomes { auth: { user: value } }; callbacks along the path are resolved first. */
  async #unpackDotProps(props: Obj): Promise<Obj> {
    const result: Obj = { ...props }
    for (const [key, original] of Object.entries(props)) {
      if (!key.includes('.')) continue
      let value = original
      if (typeof value === 'function') value = await (value as () => unknown)()
      await this.#ensurePathIsTraversable(result, key)
      delete result[key]
      Arr.set(result, key, value)
    }
    return result
  }

  async #ensurePathIsTraversable(props: Obj, dotKey: string): Promise<void> {
    let current: Obj = props
    for (const segment of dotKey.split('.').slice(0, -1)) {
      if (current[segment] === undefined || current[segment] === null) return
      if (typeof current[segment] === 'function') current[segment] = await (current[segment] as () => unknown)()
      const value = current[segment]
      if (typeof value === 'object' && value !== null && !isContainer(value)) current[segment] = this.#serialize(value)
      const walked = current[segment]
      if (typeof walked !== 'object' || walked === null) return
      // Copy every object on the path (keeping its prototype) so setting the dotted key never writes into one the caller owns.
      current[segment] = Array.isArray(walked) ? [...walked] : Object.assign(Object.create(Object.getPrototypeOf(walked) as object | null) as Obj, walked)
      current = current[segment] as Obj
    }
  }
}
