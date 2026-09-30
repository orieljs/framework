import type { PropCallback } from '@orieljs/contracts'

/** A value or a (possibly async) callback that produces it. */
export type PropValue<T> = T | PropCallback<T>

/** Where a mergeable prop is merged on the client (Laravel's MergesProps). */
interface MergeState {
  merge: boolean
  deep: boolean
  append: boolean
  appendPaths: string[]
  prependPaths: string[]
  matchOn: string[]
}

/** Once-prop settings (Laravel's ResolvesOnce). */
interface OnceState {
  once: boolean
  fresh: boolean
  key: string | undefined
  ttlSeconds: number | undefined
}

/**
 * The base of every Inertia prop type. `resolve()` produces the value; the flags say how the PropsResolver treats
 * it. Subclasses switch the behaviours on, which is how Laravel's traits and marker interfaces work.
 */
export abstract class Prop<T = unknown> {
  /** A phantom field that carries the value type for the generated page props. Never set at runtime. */
  declare readonly __value?: T
  /** Which prop type this is: the generated page props make deferred and optional props optional keys. */
  abstract readonly kind: 'always' | 'optional' | 'defer' | 'merge' | 'once' | 'scroll'

  protected readonly mergeState: MergeState = { merge: false, deep: false, append: true, appendPaths: [], prependPaths: [], matchOn: [] }
  protected readonly onceState: OnceState = { once: false, fresh: false, key: undefined, ttlSeconds: undefined }
  protected deferred = false
  protected deferGroup: string | undefined

  constructor(protected readonly value: PropValue<T>) {}

  /** Calls the callback, if the value is one. */
  async resolve(): Promise<unknown> {
    return typeof this.value === 'function' ? await (this.value as PropCallback<T>)() : this.value
  }

  /** Never sent on the first load (OptionalProp, DeferProp). */
  ignoresFirstLoad(): boolean {
    return false
  }

  /** Sent even when a partial reload didn't ask for it (AlwaysProp). */
  isAlways(): boolean {
    return false
  }

  /** Errors are reported and the prop is left out, instead of failing the page (defer(..., { rescue: true })). */
  shouldRescue(): boolean {
    return false
  }

  // Once (honoured by OptionalProp, DeferProp, MergeProp and OnceProp) ------------------------------------

  /** once(), once(false), once(true, { as: 'key', until: 3600 }). */
  once(value = true, options: { as?: string; until?: Date | number } = {}): this {
    this.onceState.once = value
    if (options.as !== undefined) this.onceState.key = options.as
    if (options.until !== undefined) this.onceState.ttlSeconds = secondsUntil(options.until)
    return this
  }

  /** A custom once key, so pages can share the prop under different names. */
  as(key: string): this {
    this.onceState.key = key
    return this
  }

  /** Send the prop again even though the client already has it. */
  fresh(value = true): this {
    this.onceState.fresh = value
    return this
  }

  /** Expire after a number of seconds, or at a Date. */
  until(delay: Date | number): this {
    this.onceState.ttlSeconds = secondsUntil(delay)
    return this
  }

  // Merging -------------------------------------------------------------------------------------------------

  isMergeable(): boolean {
    return false
  }

  shouldMerge(): boolean {
    return this.isMergeable() && this.mergeState.merge
  }

  shouldDeepMerge(): boolean {
    return this.mergeState.deep
  }

  matchesOn(): string[] {
    return [...this.mergeState.matchOn]
  }

  appendsAtRoot(): boolean {
    return this.mergeState.append && this.mergesAtRoot()
  }

  prependsAtRoot(): boolean {
    return !this.mergeState.append && this.mergesAtRoot()
  }

  appendsAtPaths(): string[] {
    return [...this.mergeState.appendPaths]
  }

  prependsAtPaths(): string[] {
    return [...this.mergeState.prependPaths]
  }

  protected mergesAtRoot(): boolean {
    return this.mergeState.appendPaths.length === 0 && this.mergeState.prependPaths.length === 0
  }

  // Deferring -----------------------------------------------------------------------------------------------

  isDeferrable(): boolean {
    return false
  }

  shouldDefer(): boolean {
    return this.isDeferrable() && this.deferred
  }

  group(): string {
    return this.deferGroup ?? 'default'
  }

  // Once ----------------------------------------------------------------------------------------------------

  isOnceable(): boolean {
    return false
  }

  shouldResolveOnce(): boolean {
    return this.isOnceable() && this.onceState.once
  }

  shouldBeRefreshed(): boolean {
    return this.onceState.fresh
  }

  getKey(): string | undefined {
    return this.onceState.key
  }

  /** Epoch milliseconds, or null when the prop never expires. */
  expiresAt(): number | null {
    return this.onceState.ttlSeconds === undefined ? null : (Math.floor(Date.now() / 1000) + this.onceState.ttlSeconds) * 1000
  }
}

/** The fluent merge API shared by MergeProp, DeferProp and ScrollProp. */
export abstract class MergeableProp<T = unknown> extends Prop<T> {
  override isMergeable(): boolean {
    return true
  }

  merge(): this {
    this.mergeState.merge = true
    return this
  }

  deepMerge(): this {
    this.mergeState.deep = true
    return this.merge()
  }

  /** Match array items on these keys instead of appending duplicates: matchOn('id'). */
  matchOn(keys: string | string[]): this {
    this.mergeState.matchOn = [keys].flat()
    return this
  }

  /** append() at the root, append('data') at a path, append('data', 'id') with a match key, or a map of both. */
  append(path: boolean | string | string[] | Record<string, string> = true, matchOn?: string): this {
    return this.#place('append', path, matchOn)
  }

  prepend(path: boolean | string | string[] | Record<string, string> = true, matchOn?: string): this {
    return this.#place('prepend', path, matchOn)
  }

  #place(side: 'append' | 'prepend', path: boolean | string | string[] | Record<string, string>, matchOn?: string): this {
    if (typeof path === 'boolean') {
      this.mergeState.append = side === 'append' ? path : !path
      return this
    }
    if (Array.isArray(path)) {
      for (const entry of path) this.#place(side, entry)
      return this
    }
    if (typeof path === 'object') {
      for (const [entry, key] of Object.entries(path)) this.#place(side, entry, key)
      return this
    }
    ;(side === 'append' ? this.mergeState.appendPaths : this.mergeState.prependPaths).push(path)
    if (matchOn !== undefined && matchOn !== '') this.mergeState.matchOn = [...this.mergeState.matchOn, `${path}.${matchOn}`]
    return this
  }
}

/** Seconds from now until `delay` (a Date, or a number of seconds). */
export function secondsUntil(delay: Date | number): number {
  return delay instanceof Date ? Math.max(0, Math.round((delay.getTime() - Date.now()) / 1000)) : delay
}
