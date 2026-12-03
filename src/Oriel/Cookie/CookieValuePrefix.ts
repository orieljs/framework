import { createHmac, timingSafeEqual } from 'node:crypto'

// The prefix depends only on the key and the name: each is computed once. Names come from requests, so each key keeps
// at most this many; past them a prefix is computed each time.
const MAX_NAMES = 100
const prefixes = new WeakMap<Uint8Array, Map<string, string>>()

/**
 * Laravel's CookieValuePrefix: encrypted cookie values start with hmac_sha1(name + 'v2', key) + '|', which binds
 * each value to its cookie name so an encrypted value can't be replayed under another cookie.
 */
export const CookieValuePrefix = {
  create(name: string, key: Uint8Array): string {
    let names = prefixes.get(key)
    const known = names?.get(name)
    if (known !== undefined) return known
    const prefix = `${createHmac('sha1', key).update(`${name}v2`).digest('hex')}|`
    if (names === undefined) prefixes.set(key, (names = new Map()))
    if (names.size < MAX_NAMES) names.set(name, prefix)
    return prefix
  },

  remove(value: string): string {
    return value.slice(41)
  },

  /** The value without its prefix when the prefix matches one of the keys, else undefined. */
  validate(name: string, value: string, keys: Uint8Array[]): string | undefined {
    const actual = Buffer.from(value.slice(0, 41))
    for (const key of keys) {
      const expected = Buffer.from(CookieValuePrefix.create(name, key))
      if (actual.length === expected.length && timingSafeEqual(actual, expected)) return CookieValuePrefix.remove(value)
    }
    return undefined
  },
}
