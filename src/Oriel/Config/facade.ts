import { ConfigRepository } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** How the error names a value's type: string, number, boolean, array, object, null, undefined. */
const kind = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Laravel 12's typed getters: the value, or an error naming the key when the value isn't of the type asked for. */
function typed<T>(repository: ConfigRepository, key: string, defaultValue: unknown, expected: string, check: (value: unknown) => boolean): T {
  const value = repository.get<unknown>(key, defaultValue)
  if (!check(value)) throw new TypeError(`Configuration value for key [${key}] must be ${expected}, ${kind(value)} given.`)
  return value as T
}

/**
 * Laravel's Config facade: the bound ConfigRepository (`get`, `set`, `has`, `push`, `all`), with Laravel 12's
 * `prepend()`, `getMany()` and typed getters (`string()`, `integer()`, `float()`, `boolean()`, `array()`). A float is
 * any number (JavaScript has one number type); an array is a list or an object (a config section).
 */
export const Config = facade(ConfigRepository, {
  /** Several keys at once: a list of keys, or an object of keys and their defaults. */
  getMany(this: ConfigRepository, keys: readonly string[] | Readonly<Record<string, unknown>>): Record<string, unknown> {
    const entries: Array<[string, unknown]> = Array.isArray(keys) ? keys.map((key: string) => [key, undefined]) : Object.entries(keys)
    return Object.fromEntries(entries.map(([key, fallback]) => [key, this.get(key, fallback)]))
  },
  /** Puts a value first in the array at `key` (creating it when missing). */
  prepend(this: ConfigRepository, key: string, value: unknown): void {
    const current = this.get<unknown>(key, [])
    this.set(key, [value, ...(Array.isArray(current) ? current : [current])])
  },
  string(this: ConfigRepository, key: string, defaultValue?: string): string {
    return typed(this, key, defaultValue, 'a string', (value) => typeof value === 'string')
  },
  integer(this: ConfigRepository, key: string, defaultValue?: number): number {
    return typed(this, key, defaultValue, 'an integer', (value) => Number.isInteger(value))
  },
  float(this: ConfigRepository, key: string, defaultValue?: number): number {
    return typed(this, key, defaultValue, 'a float', (value) => typeof value === 'number')
  },
  boolean(this: ConfigRepository, key: string, defaultValue?: boolean): boolean {
    return typed(this, key, defaultValue, 'a boolean', (value) => typeof value === 'boolean')
  },
  array(this: ConfigRepository, key: string, defaultValue?: unknown[] | Record<string, unknown>): unknown[] | Record<string, unknown> {
    return typed(this, key, defaultValue, 'an array', (value) => Array.isArray(value) || isPlainObject(value))
  },
})
