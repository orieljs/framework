import { EventDispatcher, type Class, type Listener } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { assert } from '../assert'
import { bound, install, matchesAny, nameOf, type CountOrFilter, type Target } from './support'

/** One dispatch: the event object (or name) and its payload. */
export interface DispatchedEvent {
  event: object | string
  payload: unknown[]
}

type EventFilter<E> = (event: E, payload: unknown[]) => boolean

/** A listener as assertListening() expects it: a class, a [class, method] pair, a closure, or Function for any closure. */
export type ExpectedListener = Listener<never> | readonly [Class<object>, string] | FunctionConstructor

/** What a dispatcher that can list its listeners (Events' Dispatcher) offers. */
interface ListsListeners {
  getRawListeners(): ReadonlyMap<unknown, readonly unknown[]>
}

const isClass = (value: unknown): value is Class<{ handle?: unknown }> =>
  typeof value === 'function' && typeof (value.prototype as { handle?: unknown } | undefined)?.handle === 'function'

/** A [class, method] pair: a listener class registered on its own is [class, 'handle']. */
const asPair = (listener: unknown): [unknown, string] | undefined => {
  if (Array.isArray(listener) && listener.length === 2 && typeof listener[1] === 'string') return [listener[0], listener[1]]
  return isClass(listener) ? [listener, 'handle'] : undefined
}

/** Laravel's comparison: the same listener, or Closure::class (here Function) for any closure. */
function listenerMatches(registered: unknown, expected: ExpectedListener): boolean {
  if (expected === Function) return typeof registered === 'function' && !isClass(registered)
  const [left, right] = [asPair(registered), asPair(expected)]
  if (left && right) return left[0] === right[0] && left[1] === right[1]
  return registered === expected
}

/** How the failure message names the listener: the class, Class@method, or Closure. */
function listenerName(listener: ExpectedListener): string {
  const pair = asPair(listener)
  if (pair === undefined) return 'Closure'
  const [owner, method] = pair as [Class<object>, string]
  return Array.isArray(listener) ? `${owner.name}@${method}` : owner.name
}

/**
 * Laravel's Event::fake(): records dispatched events instead of running listeners. With a list, only those
 * events are faked and everything else reaches the original dispatcher (so model events keep working).
 */
export class EventFake implements EventDispatcher {
  readonly events: DispatchedEvent[] = []

  constructor(
    readonly dispatcher: EventDispatcher | undefined,
    private readonly eventsToFake: Target[] = [],
    private eventsToDispatch: Target[] = [],
  ) {}

  /** Installs the fake (on the current container) and returns it: `const events = EventFake.fake([OrderShipped])`. */
  static fake(eventsToFake: Target | Target[] = []): EventFake {
    return install(EventDispatcher, new EventFake(EventFake.original(), [eventsToFake].flat()))
  }

  /** Fakes every event except these. */
  static fakeExcept(eventsToDispatch: Target | Target[]): EventFake {
    return install(EventDispatcher, new EventFake(EventFake.original(), [], [eventsToDispatch].flat()))
  }

  private static original(): EventDispatcher | undefined {
    const current = bound(EventDispatcher)
    return current instanceof EventFake ? current.dispatcher : current
  }

  except(events: Target | Target[]): this {
    this.eventsToDispatch = [...this.eventsToDispatch, ...[events].flat()]
    return this
  }

  // EventDispatcher -----------------------------------------------------------------------------------------

  listen<E>(events: Class<E> | string | Array<Class<E> | string>, listener: Listener<E>): void {
    this.dispatcher?.listen(events, listener)
  }

  hasListeners(event: Class<unknown> | string): boolean {
    return this.dispatcher?.hasListeners(event) ?? false
  }

  async dispatch(event: object | string, payload: unknown[] = []): Promise<unknown[]> {
    if (this.shouldFake(event)) {
      this.events.push({ event, payload })
      return []
    }
    return this.dispatcher?.dispatch(event, payload) ?? []
  }

  /** Faked events return undefined (never false), so halting model events such as `saving` still proceed. */
  async until(event: object | string, payload: unknown[] = []): Promise<unknown> {
    if (this.shouldFake(event)) {
      this.events.push({ event, payload })
      return undefined
    }
    return this.dispatcher?.until(event, payload)
  }

  subscribe(subscriber: Class<{ subscribe(events: EventDispatcher): void }>): void {
    this.dispatcher?.subscribe(subscriber)
  }

  forget(event: Class<unknown> | string): void {
    this.dispatcher?.forget(event)
  }

  // Assertions ------------------------------------------------------------------------------------------------

  /** Dispatched at least once; a number asserts the exact count; a function filters (event, payload). */
  assertDispatched<E>(event: Class<E> | string, callback?: CountOrFilter<[E, unknown[]]>): void {
    if (typeof callback === 'number') return this.assertDispatchedTimes(event, callback)
    assert(this.dispatched(event, callback).length > 0, `The expected [${nameOf(event)}] event was not dispatched.`)
  }

  assertDispatchedTimes<E>(event: Class<E> | string, times = 1): void {
    const count = this.dispatched(event).length
    assert(count === times, `The expected [${nameOf(event)}] event was dispatched ${count} times instead of ${times} times.`, { actual: count, expected: times })
  }

  assertNotDispatched<E>(event: Class<E> | string, callback?: EventFilter<E>): void {
    assert(this.dispatched(event, callback).length === 0, `The unexpected [${nameOf(event)}] event was dispatched.`)
  }

  assertNothingDispatched(): void {
    const names = this.events.map(({ event }) => nameOf(event))
    assert(names.length === 0, `${names.length} unexpected events were dispatched:\n\n- ${names.join('\n- ')}`)
  }

  /**
   * Laravel's assertListening(event, listener): the original dispatcher has that listener for the event (a class, a
   * [class, method] pair, the same closure, or Function for any closure; wildcard listeners count for a string event).
   * With only the event, any listener will do.
   */
  assertListening(event: Class<unknown> | string, listener?: ExpectedListener): void {
    if (listener === undefined) {
      assert(this.hasListeners(event), `Event [${nameOf(event)}] does not have any listeners.`)
      return
    }
    assert(
      this.listenersFor(event).some((registered) => listenerMatches(registered, listener)),
      `Event [${nameOf(event)}] does not have the [${listenerName(listener)}] listener attached to it`,
    )
  }

  /** The recorded events (objects, or names for string events) that match. */
  dispatched<E>(event: Class<E> | string, callback?: EventFilter<E>): E[] {
    return this.events
      .filter((record) => matchesAny(record.event, [event]) && (callback === undefined || callback(record.event as E, record.payload)))
      .map((record) => record.event as E)
  }

  hasDispatched(event: Class<unknown> | string): boolean {
    return this.dispatched(event).length > 0
  }

  /** The original dispatcher's listeners for the event, as registered, wildcard ones included for a string event. */
  private listenersFor(event: Class<unknown> | string): unknown[] {
    const raw = (this.dispatcher as Partial<ListsListeners> | undefined)?.getRawListeners?.()
    if (raw === undefined) return []
    const listeners = [...(raw.get(event) ?? [])]
    if (typeof event !== 'string') return listeners
    for (const [key, list] of raw) {
      if (typeof key === 'string' && key !== event && key.includes('*') && Str.is(key, event)) listeners.push(...list)
    }
    return listeners
  }

  private shouldFake(event: object | string): boolean {
    if (matchesAny(event, this.eventsToDispatch)) return false
    return this.eventsToFake.length === 0 || matchesAny(event, this.eventsToFake)
  }
}
