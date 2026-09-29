import { EventDispatcher, type Class, type Listener } from '@orieljs/contracts'
import { assert } from '../assert'
import { bound, install, matchesAny, nameOf, type CountOrFilter, type Target } from './support'

/** One dispatch: the event object (or name) and its payload. */
export interface DispatchedEvent {
  event: object | string
  payload: unknown[]
}

type EventFilter<E> = (event: E, payload: unknown[]) => boolean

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

  /** The original dispatcher has a listener for the event. */
  assertListening(event: Class<unknown> | string): void {
    assert(this.hasListeners(event), `Event [${nameOf(event)}] does not have any listeners.`)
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

  private shouldFake(event: object | string): boolean {
    if (matchesAny(event, this.eventsToDispatch)) return false
    return this.eventsToFake.length === 0 || matchesAny(event, this.eventsToFake)
  }
}
