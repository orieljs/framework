/**
 * Cache values always round-trip through JSON.stringify/JSON.parse, on every store — even the in-process
 * memory store — so switching `cache.default` never changes behaviour. Practical limits this implies:
 *  - A Date becomes a string (ISO 8601). Read it back with `new Date(...)`, or use a Model cast.
 *  - undefined properties on an object are dropped, and a bare `undefined` value is stored as `null` (it reads
 *    back as `null`, not as a miss: `undefined` is only ever the "cache miss" result of a read).
 *  - NaN and Infinity become `null`.
 *  - Map, Set, class instances, functions and symbols do not round-trip: plain data only.
 */
export function serialize(value: unknown): string {
  return JSON.stringify(value) ?? 'null'
}

export function deserialize(raw: string): unknown {
  return JSON.parse(raw)
}

/** Deep-clones `value` through JSON, applying the same limits as every persisted store. */
export function roundTrip<T>(value: T): T {
  return JSON.parse(serialize(value)) as T
}
