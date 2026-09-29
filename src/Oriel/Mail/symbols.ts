/**
 * The Queue/Bus protocol's shared marker (the "Queue/Bus protocol" section of the Queue/Bus design notes):
 * `Symbol.for('oriel:bus.shouldQueue')` is a *global* registry key, so `Symbol.for` called here returns the
 * literal same runtime symbol Bus's `Queueable` base class and `isQueueable()` use — genuinely shared state, with
 * no import needed (and none allowed: Mail can't import `@orieljs/bus`).
 */
export const SHOULD_QUEUE: unique symbol = Symbol.for('oriel:bus.shouldQueue')
