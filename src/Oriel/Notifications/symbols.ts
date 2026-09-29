/**
 * The Queue/Bus protocol's shared marker (the "Queue/Bus protocol" section of the Queue/Bus design notes) —
 * identical to Mail's `symbols.ts`. `Symbol.for` is a *global* registry key, so this is the literal same runtime
 * symbol Bus's `Queueable` base class and `isQueueable()` use, with no import needed (and none allowed).
 */
export const SHOULD_QUEUE: unique symbol = Symbol.for('oriel:bus.shouldQueue')
