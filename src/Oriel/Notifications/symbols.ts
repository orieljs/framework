/**
 * The Queue/Bus protocol's shared marker (the "Queue/Bus protocol" section of the Queue/Bus design notes) —
 * identical to Mail's `symbols.ts`. `Symbol.for` is a *global* registry key, so this is the literal same runtime
 * symbol Bus's `Queueable` base class and `isQueueable()` use, with no import needed (and none allowed).
 */
export const SHOULD_QUEUE: unique symbol = Symbol.for('oriel:bus.shouldQueue')

/**
 * Bus's UNIQUE key, the same `Symbol.for`: the uniqueness a SendQueuedNotifications carries for its notification,
 * read by Bus's isUnique() and UniqueLock. Symbol-keyed, so the payload never carries it.
 */
export const UNIQUE: unique symbol = Symbol.for('oriel:bus.unique')

/** Bus's UniqueSpec, declared again here (Notifications can't import Bus): the lock is `oriel_unique_job:<name>:<id>`. */
export interface UniqueSpec {
  name: string
  id: string
  for?: number
  untilProcessing?: boolean
  via?: string
}

interface UniqueMembers {
  uniqueId?: () => unknown
  uniqueFor?: number | (() => unknown)
  uniqueUntilProcessing?: boolean
  uniqueVia?: () => unknown
}

/**
 * Laravel's ShouldBeUnique read off a notification, by Bus's isUnique() rule (it defines uniqueId(), uniqueFor,
 * uniqueUntilProcessing or uniqueVia()), each value resolved now, at dispatch. undefined when it declares none.
 */
export function uniqueSpecOf(target: object, name: string): UniqueSpec | undefined {
  const members = target as UniqueMembers
  const declared =
    typeof members.uniqueId === 'function' ||
    members.uniqueFor !== undefined ||
    members.uniqueUntilProcessing === true ||
    typeof members.uniqueVia === 'function'
  if (!declared) return undefined
  const id = typeof members.uniqueId === 'function' ? members.uniqueId.call(target) : undefined
  const spec: UniqueSpec = { name, id: id === undefined || id === null ? '' : String(id) }
  const uniqueFor = typeof members.uniqueFor === 'function' ? members.uniqueFor.call(target) : members.uniqueFor
  if (typeof uniqueFor === 'number') spec.for = uniqueFor
  if (members.uniqueUntilProcessing === true) spec.untilProcessing = true
  const via = typeof members.uniqueVia === 'function' ? members.uniqueVia.call(target) : undefined
  if (typeof via === 'string') spec.via = via
  return spec
}
