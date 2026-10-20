import type { Class, Container, EventDispatcher, ListenerClass } from '@orieljs/contracts'
import { BusDispatcher, ClassRegistry } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { CallQueuedListener } from './CallQueuedListener'
import { EventsNeedBusDispatcherError, EventsNeedClassRegistryError, InvalidListenerError } from './errors'
import { isListenerClass, isListenerTuple, type ListenerTuple } from './listeners'
import { isQueueableListener, queueOptionsOf, UNIQUE, uniqueSpecOf } from './queueable'

export type EventKey = Class<unknown> | string
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a listener closure's parameter list is arbitrary
type Registration<E> = ((...args: any[]) => unknown) | ListenerClass<E> | ListenerTuple<E>

const nameOf = (key: EventKey): string => (typeof key === 'string' ? key : (key as unknown as { name: string }).name)

/**
 * Laravel's Illuminate\Events\Dispatcher, on top of Oriel's Container. dispatch() and until() share run(), which
 * mirrors Dispatcher::dispatch($event, $payload, $halt): halt=true (until()) returns the first non-undefined
 * response and stops; either way, a literal `false` response stops the remaining listeners.
 */
export class Dispatcher implements EventDispatcher {
  private readonly listeners = new Map<EventKey, Array<Registration<unknown>>>()

  constructor(protected readonly container: Container) {}

  listen<E>(events: Class<E> | string | Array<Class<E> | string>, listener: Registration<E>): void {
    if (typeof listener !== 'function' && !isListenerTuple(listener)) {
      const label = Array.isArray(events) ? events.map((e) => nameOf(e as EventKey)).join(', ') : nameOf(events as EventKey)
      throw new InvalidListenerError(label)
    }
    for (const event of (Array.isArray(events) ? events : [events]) as EventKey[]) {
      const list = this.listeners.get(event) ?? []
      list.push(listener as Registration<unknown>)
      this.listeners.set(event, list)
    }
  }

  hasListeners(event: Class<unknown> | string): boolean {
    if ((this.listeners.get(event)?.length ?? 0) > 0) return true
    return typeof event === 'string' && this.wildcardPatternsFor(event).some((pattern) => (this.listeners.get(pattern)?.length ?? 0) > 0)
  }

  forget(event: Class<unknown> | string): void {
    this.listeners.delete(event)
  }

  /** Laravel's getRawListeners(): each event's listeners as registered (closures, classes, [class, method]). A copy. */
  getRawListeners(): Map<EventKey, Array<Registration<unknown>>> {
    return new Map([...this.listeners].map(([event, list]) => [event, [...list]]))
  }

  /** Introspection for the event:list command. Not part of the EventDispatcher contract. */
  registeredEvents(): Array<{ event: string; listeners: number }> {
    const rows: Array<{ event: string; listeners: number }> = []
    for (const [key, list] of this.listeners) rows.push({ event: nameOf(key), listeners: list.length })
    return rows.sort((a, b) => a.event.localeCompare(b.event))
  }

  subscribe(subscriber: Class<{ subscribe(events: EventDispatcher): void }>): void {
    const instance = this.container.make(subscriber) as { subscribe: (events: EventDispatcher) => unknown }
    const result = instance.subscribe(this)
    if (!result || typeof result !== 'object') return
    for (const [event, methods] of Object.entries(result as Record<string, string | string[]>)) {
      for (const method of Array.isArray(methods) ? methods : [methods]) {
        this.listen(event, [subscriber, method] as ListenerTuple<unknown>)
      }
    }
  }

  async dispatch(event: object | string, payload: unknown[] = []): Promise<unknown[]> {
    return (await this.run(event, payload, false)) as unknown[]
  }

  /** Stops at the first listener whose response isn't undefined, and returns it. */
  async until(event: object | string, payload: unknown[] = []): Promise<unknown> {
    return this.run(event, payload, true)
  }

  private async run(event: object | string, payload: unknown[], halt: boolean): Promise<unknown> {
    const isString = typeof event === 'string'
    const key: EventKey = isString ? event : (event.constructor as Class<unknown>)
    const args: unknown[] = isString ? payload : [event]
    const responses: unknown[] = []
    for (const { listener, wildcard } of this.listenersFor(key)) {
      const response = await this.call(listener, key, args, wildcard)
      if (halt && response !== undefined) return response
      if (response === false) break
      responses.push(response)
    }
    return halt ? undefined : responses
  }

  /**
   * Exact-key listeners first, in registration order, then every matching wildcard pattern's listeners. Both the
   * exact-key list and the set of matching wildcard patterns (and their listeners) are snapshotted into plain
   * arrays before the first listener runs, so a listener that registers another listener for this same event (or
   * a new matching wildcard) while running does not also run in this dispatch — it only runs starting with the
   * next one, like Laravel.
   */
  protected *listenersFor(key: EventKey): Iterable<{ listener: Registration<unknown>; wildcard: boolean }> {
    const exact = [...(this.listeners.get(key) ?? [])]
    const wildcardLists = typeof key === 'string' ? this.wildcardPatternsFor(key).map((pattern) => [...(this.listeners.get(pattern) ?? [])]) : []
    for (const listener of exact) yield { listener, wildcard: false }
    for (const list of wildcardLists) {
      for (const listener of list) yield { listener, wildcard: true }
    }
  }

  private wildcardPatternsFor(event: string): string[] {
    const patterns: string[] = []
    for (const key of this.listeners.keys()) {
      if (typeof key === 'string' && key !== event && key.includes('*') && Str.is(key, event)) patterns.push(key)
    }
    return patterns
  }

  /**
   * Instantiates class/tuple listeners through the container (listener classes have DI-only constructors, so this
   * is cheap and side-effect-free even when the listener turns out to be queued), then queues instead of invoking
   * inline when the constructed instance opts into queueing (the decision reads the instance, matching the
   * Queue/Bus protocol's own isQueueable(), not just the class's static members).
   */
  protected async call(listener: Registration<unknown>, key: EventKey, args: unknown[], wildcard: boolean): Promise<unknown> {
    const callArgs = wildcard ? [nameOf(key), args] : args
    if (isListenerTuple(listener)) {
      const [cls, method] = listener
      const instance = this.container.make(cls) as Record<string, unknown>
      if (isQueueableListener(cls, instance)) return this.queue(cls, instance, method, callArgs)
      return (instance[method] as (...a: unknown[]) => unknown)(...callArgs)
    }
    if (isListenerClass(listener)) {
      const instance = this.container.make(listener) as Record<string, unknown> & { handle: (...a: unknown[]) => unknown }
      if (isQueueableListener(listener, instance)) return this.queue(listener, instance, 'handle', callArgs)
      return instance.handle(...callArgs)
    }
    return (listener as (...a: unknown[]) => unknown)(...callArgs)
  }

  /**
   * Wraps the call as a CallQueuedListener job and dispatches it through BusDispatcher. Never runs inline; the
   * already-constructed `instance` is used only to read its ShouldQueue options (queueOptionsOf), never to run
   * handle()/method() — the worker builds its own instance from the registered class name.
   */
  private async queue(cls: Class<unknown>, instance: object, method: string, data: unknown[]): Promise<undefined> {
    const name = nameOf(cls)
    if (!this.container.bound(BusDispatcher)) throw new EventsNeedBusDispatcherError(name)
    if (!this.container.bound(ClassRegistry)) throw new EventsNeedClassRegistryError(name)
    const registry = this.container.make(ClassRegistry)
    const registeredName = registry.nameOf(cls) ?? registry.register(cls)
    const job = new CallQueuedListener(registeredName, method, data)
    Object.assign(job, queueOptionsOf(cls, instance))
    // A unique listener makes the job unique, under the listener's name (Laravel 13's ShouldBeUnique listeners).
    const unique = uniqueSpecOf(cls, instance, registeredName, data)
    if (unique) (job as unknown as Record<PropertyKey, unknown>)[UNIQUE] = unique
    await this.container.make(BusDispatcher).dispatch(job)
    return undefined
  }
}
