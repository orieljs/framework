import { AssertionError } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'

/** Fails the current test. `actual`/`expected` make Vitest print a diff. */
export function fail(message: string, details: { actual?: unknown; expected?: unknown } = {}): never {
  const error = new AssertionError({ message, actual: details.actual, expected: details.expected, operator: 'fail' })
  // Node's `diff: 'simple'` would be printed by Vitest as the diff itself; Vitest computes its own from actual/expected.
  delete (error as { diff?: unknown }).diff
  Error.captureStackTrace?.(error, fail)
  throw error
}

export function assert(condition: unknown, message: string | (() => string), details?: { actual?: unknown; expected?: unknown }): asserts condition {
  if (!condition) fail(typeof message === 'function' ? message() : message, details)
}

/** Readable form of any value for failure messages. */
export function format(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'function') return value.name === '' ? '[Function]' : `[Function ${value.name}]`
  try {
    return JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? `${item}n` : item)) ?? String(value)
  } catch {
    return String(value)
  }
}

/** Laravel's e() (Testing can't import @orieljs/view). */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[char]!)
}

export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

/** Deep equality ignoring object key order (Laravel canonicalizes both sides before comparing). */
export function equals(a: unknown, b: unknown): boolean {
  return isDeepStrictEqual(canonical(a), canonical(b))
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]))
  }
  return value
}

/** Laravel's assertArraySubset: every key of `subset` exists in `actual` with a matching value (recursively). */
export function isSubset(subset: unknown, actual: unknown): boolean {
  if (typeof subset !== 'object' || subset === null) return equals(subset, actual)
  if (typeof actual !== 'object' || actual === null) return false
  if (Array.isArray(subset) !== Array.isArray(actual)) return false
  return Object.entries(subset).every(([key, value]) => Object.hasOwn(actual, key) && isSubset(value, (actual as Record<string, unknown>)[key]))
}

/** Every object anywhere in the tree. */
export function* objectsIn(value: unknown): Generator<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) return
  if (!Array.isArray(value)) yield value as Record<string, unknown>
  for (const child of Object.values(value)) yield* objectsIn(child)
}

/** Some object in the tree has `key` with a value equal to `expected` (a JSON fragment pair). */
export function containsPair(tree: unknown, key: string, expected: unknown): boolean {
  for (const object of objectsIn(tree)) if (Object.hasOwn(object, key) && isSubset(expected, object[key])) return true
  return false
}

/** Laravel's JSON structure: `['id', { author: ['name'] }]`, and `'*'` for "every element". */
export type JsonStructure = Array<string | { [key: string]: JsonStructure }> | { [key: string]: JsonStructure }

export function assertStructure(structure: JsonStructure, data: unknown, path = ''): void {
  const at = (key: string) => (path === '' ? key : `${path}.${key}`)
  const hasKey = (key: string) => typeof data === 'object' && data !== null && Object.hasOwn(data, key)
  if (Array.isArray(structure)) {
    for (const item of structure) {
      if (typeof item === 'string') assert(hasKey(item), `Failed asserting that the JSON has the key [${at(item)}].`, { actual: data })
      else assertStructure(item, data, path)
    }
    return
  }
  for (const [key, nested] of Object.entries(structure)) {
    if (key === '*') {
      assert(Array.isArray(data) || (typeof data === 'object' && data !== null), `Failed asserting that [${path || 'the JSON'}] is a list.`, { actual: data })
      for (const [index, element] of Object.entries(data as object)) assertStructure(nested, element, at(index))
      continue
    }
    assert(hasKey(key), `Failed asserting that the JSON has the key [${at(key)}].`, { actual: data })
    assertStructure(nested, (data as Record<string, unknown>)[key], at(key))
  }
}
