import { collect, type Collection } from '@orieljs/collections'
import type { ValidatedInput as ValidatedInputContract } from '@orieljs/contracts'
import { Arr } from './Arr'

type Keys<K extends string> = Array<K | readonly K[]>

const flatKeys = (keys: ReadonlyArray<string | readonly string[]>): string[] => keys.flatMap((key) => (typeof key === 'string' ? [key] : [...key]))

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** A copy of the plain objects and arrays; any other value (a file, a date, a model) is kept as it is. */
function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copy) as T
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)])) as T
  return value
}

/**
 * Laravel's ValidatedInput: what `safe()` gives, the validated data with helpers to pick from it. Keys may be dotted
 * (`address.city`). Each method returns a copy, so changing it leaves the input as it was.
 */
export class ValidatedInput<T extends object = Record<string, unknown>> implements ValidatedInputContract<T> {
  readonly #input: T

  constructor(input: T) {
    this.#input = input
  }

  all(): T {
    return copy(this.#input)
  }

  /** The keys given that are there, as `{ key: value }`; a dotted key is nested. */
  only<K extends keyof T & string>(...keys: Keys<K>): Pick<T, K> {
    const results: Record<string, unknown> = {}
    for (const key of flatKeys(keys)) if (Arr.has(this.#input, key)) Arr.set(results, key, copy(Arr.get(this.#input, key)))
    return results as Pick<T, K>
  }

  /** Everything but the keys given. */
  except<K extends keyof T & string>(...keys: Keys<K>): Omit<T, K> {
    const results = this.all() as Record<string, unknown>
    for (const key of flatKeys(keys)) Arr.forget(results, key)
    return results as Omit<T, K>
  }

  /** A new input with the values added (replacing the keys they share). */
  merge<U extends Record<string, unknown>>(values: U): ValidatedInput<T & U> {
    return new ValidatedInput({ ...this.all(), ...values } as T & U)
  }

  /**
   * Laravel's collect(): a collection of the input's values, or of those of the list (or object) at `key`; a value
   * alone is a collection of one.
   */
  collect(key?: string): Collection<unknown> {
    const value = key === undefined ? this.#input : Arr.get(this.#input, key)
    if (value === undefined || value === null) return collect<unknown>([])
    if (Array.isArray(value)) return collect<unknown>(copy(value))
    if (isPlainObject(value)) return collect<unknown>(Object.values(copy(value)))
    return collect<unknown>([value])
  }

  /** Whether every key given is there. */
  has(...keys: Array<string | readonly string[]>): boolean {
    return flatKeys(keys).every((key) => Arr.has(this.#input, key))
  }

  /** The value at `key` (dotted or not), else `defaultValue`; everything without a key. */
  input(key?: string, defaultValue?: unknown): unknown {
    return key === undefined ? this.all() : copy(Arr.get(this.#input, key, defaultValue))
  }
}
