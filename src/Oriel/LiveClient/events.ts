import { components, type Component, type Effects } from './component'

const noop = (): void => undefined

/** A browser event (window CustomEvent): components listening for `name` (@On) run their handlers. */
export function dispatch(name: string, params: Record<string, unknown> = {}): void {
  window.dispatchEvent(new window.CustomEvent(name, { detail: params }))
}

/** Sends an event only to the components named `component` that listen for it. */
export function dispatchTo(component: string, name: string, params: Record<string, unknown> = {}): void {
  for (const target of components.values()) {
    if (target.name === component && target.listeners.includes(name)) void target.call('__dispatch', [name, params]).catch(noop)
  }
}

/** One effects.dispatches entry from the server. */
export function dispatchFrom(source: Component, event: NonNullable<Effects['dispatches']>[number]): void {
  if (event.self === true) {
    if (source.listeners.includes(event.name)) void source.call('__dispatch', [event.name, event.params]).catch(noop)
  } else if (event.to !== undefined) dispatchTo(event.to, event.name, event.params)
  else dispatch(event.name, event.params)
}

/** Listens on window for the component's events, so events from dispatch(), Alpine's $dispatch or any script reach it. */
export function listen(component: Component): void {
  for (const name of component.listeners) {
    const handler = (event: Event) => void component.call('__dispatch', [name, (event as CustomEvent).detail ?? {}]).catch(noop)
    window.addEventListener(name, handler)
    component.cleanups.push(() => window.removeEventListener(name, handler))
  }
}

/** Live.on('saved', params => …): listens for a dispatched event. Returns the function that stops listening. */
export function on(name: string, callback: (params: Record<string, unknown>) => void): () => void {
  const handler = (event: Event) => callback(((event as CustomEvent).detail ?? {}) as Record<string, unknown>)
  window.addEventListener(name, handler)
  return () => window.removeEventListener(name, handler)
}
