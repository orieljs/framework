import { ConfigRepository, ViewFactory, type ClassRegistry, type Container } from '@orieljs/contracts'
import { signValue, verifiedValue } from './checksum'
import type { Component } from './Component'
import { CorruptComponentPayloadError, LiveError } from './errors'
import { dehydrate, hydrate } from './synthesizers'

/** The purpose a lazy component's mount params are signed for. */
const PURPOSE = 'live.lazy'

/** When a lazy component loads: once its placeholder scrolls into view, or as soon as the page starts. */
export type LazyMode = 'intersect' | 'on-load'

/**
 * Livewire's lazy loading: `<Live component={Revenue} lazy />` (or `lazy="on-load"`), or `static lazy = true` on the
 * class, which `lazy={false}` turns off for one embed. `lazy` itself is never a mount param.
 */
export function lazyMode(cls: { lazy?: boolean }, params: Record<string, unknown>): LazyMode | undefined {
  const { lazy } = params
  if (lazy === 'on-load') return 'on-load'
  if (lazy === true || (lazy === undefined && cls.lazy === true)) return 'intersect'
  return undefined
}

/**
 * The placeholder of a lazy component: its `placeholder(params)` (TSX or HTML), else the `live.lazy_placeholder`
 * view, else an empty `<div>`.
 */
export async function placeholderHtml(container: Container, instance: Component, params: Record<string, unknown>): Promise<string> {
  const method = (instance as unknown as { placeholder?: (params: Record<string, unknown>) => unknown }).placeholder
  const views = container.make(ViewFactory)
  let output = typeof method === 'function' ? await method.call(instance, params) : undefined
  if (output === undefined) {
    const view = container.bound(ConfigRepository) ? container.make(ConfigRepository).get<string | null>('live.lazy_placeholder', null) : null
    output = view === null || view === undefined ? '<div></div>' : views.make(view, params)
  }
  return (typeof output === 'string' ? output : await views.renderToString(output)).trim()
}

/** What a placeholder hands back with __lazyLoad: the component it belongs to, its root tag and the mount params. */
interface LazyLoad {
  id: string
  name: string
  tag: string
  params: Record<string, unknown>
}

/** The mount params signed for one placeholder (models and dates encoded as in state, so they survive the trip). */
export function lazyPayload(key: Uint8Array, registry: ClassRegistry, load: LazyLoad): string {
  const params = Object.fromEntries(Object.entries(load.params).map(([name, value]) => [name, dehydrate(value, registry, `${load.name}.${name}`)]))
  return signValue(key, PURPOSE, { ...load, params })
}

/**
 * The mount params of a __lazyLoad call and its placeholder's root tag. A payload that was changed, or that another
 * placeholder signed, is refused as corrupt (a 403), before anything mounts.
 */
export async function lazyLoadOf(key: Uint8Array, registry: ClassRegistry, payload: unknown, component: { id: string; name: string }): Promise<{ params: Record<string, unknown>; tag: string }> {
  const load = verifiedValue(key, PURPOSE, payload) as Partial<LazyLoad> | undefined
  if (load === undefined || load.id !== component.id || load.name !== component.name || typeof load.tag !== 'string' || typeof load.params !== 'object' || load.params === null) {
    throw new CorruptComponentPayloadError(component.name)
  }
  return { params: (await hydrate([load.params, { s: 'obj' }], registry)) as Record<string, unknown>, tag: load.tag }
}

/** A lazy component must keep its placeholder's root element: its parent re-renders it as a placeholder of that tag. */
export function assertSameRoot(name: string, placeholder: string, rendered: string): void {
  if (placeholder !== rendered) {
    throw new LiveError(`The lazy component [${name}] renders a <${rendered}> where its placeholder has a <${placeholder}>: give both the same root element.`)
  }
}
