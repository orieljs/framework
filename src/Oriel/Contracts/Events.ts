import { token, type Class } from './Container'

export type ListenerClass<E> = Class<{ handle(event: E): unknown }>
export type Listener<E> = ((event: E) => unknown) | ListenerClass<E>

export interface EventDispatcher {
  /** Class events (recommended) or string events like 'eloquent.created: Post'. */
  listen<E>(events: Class<E> | string | Array<Class<E> | string>, listener: Listener<E>): void
  hasListeners(event: Class<unknown> | string): boolean
  /** Runs listeners in registration order. Listener classes that are queueable are queued. Returns results. */
  dispatch(event: object | string, payload?: unknown[]): Promise<unknown[]>
  /** Stops at the first listener that returns something other than undefined. Returns that value. */
  until(event: object | string, payload?: unknown[]): Promise<unknown>
  subscribe(subscriber: Class<{ subscribe(events: EventDispatcher): void }>): void
  forget(event: Class<unknown> | string): void
}
export const EventDispatcher = token<EventDispatcher>('Events.Dispatcher')
