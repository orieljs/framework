import { randomBytes, randomUUID } from 'node:crypto'
import pluralize from 'pluralize'
import { toAscii } from './ascii'
import { Stringable } from './Stringable'

const words = (value: string): string[] =>
  value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean)

const ALPHANUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
/** Crockford's base 32, the ULID alphabet (no I, L, O or U). */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const UUID = /^[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}$/
const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Str.is()'s patterns, compiled once: the request's is() checks the same few on every request. */
const wildcards = new Map<string, RegExp>()
const WILDCARDS_KEPT = 512

function wildcard(pattern: string): RegExp {
  let regex = wildcards.get(pattern)
  if (regex === undefined) {
    regex = new RegExp(`^${pattern.split('*').map(escapeRegex).join('.*')}$`, 's')
    // The oldest goes first, so patterns made from input can't grow it without end.
    if (wildcards.size >= WILDCARDS_KEPT) wildcards.delete(wildcards.keys().next().value!)
    wildcards.set(pattern, regex)
  }
  return regex
}
/** Escapes characters for use inside a regular expression's [character class]. */
const escapeClass = (s: string) => s.replace(/[\\\]^-]/g, '\\$&')
/** PHP's trim($value, $characters): strips any of the characters from both ends. */
const trimCharacters = (value: string, characters: string): string => {
  const set = new Set(characters)
  let start = 0
  let end = value.length
  while (start < end && set.has(value[start]!)) start++
  while (end > start && set.has(value[end - 1]!)) end--
  return value.slice(start, end)
}
/** The time in milliseconds for a 48-bit id field (UUID v7, ULID); Symfony refuses one it cannot hold too. */
const timestamp48 = (time: Date): number => {
  const ms = time.getTime()
  if (!(ms >= 0 && ms <= 2 ** 48 - 1)) throw new TypeError('The timestamp must be between 1970-01-01 and 10889-08-02.')
  return ms
}
const anyOf = (needles: string | string[]) => (Array.isArray(needles) ? needles : [needles]).filter((n) => n !== '')

export const Str = {
  /** Laravel's Str::of(): the value as a Stringable, for chaining: Str.of(title).trim().slug(). */
  of: (value: unknown = ''): Stringable => new Stringable(value === null || value === undefined ? '' : String(value)),
  ucfirst: (v: string) => v.charAt(0).toUpperCase() + v.slice(1),
  lcfirst: (v: string) => v.charAt(0).toLowerCase() + v.slice(1),
  studly: (v: string) => words(v).map((w) => Str.ucfirst(w.toLowerCase())).join(''),
  camel: (v: string) => Str.lcfirst(Str.studly(v)),
  snake: (v: string, delimiter = '_') => words(v).map((w) => w.toLowerCase()).join(delimiter),
  kebab: (v: string) => Str.snake(v, '-'),
  title: (v: string) => v.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()),
  /** Laravel's Str::ascii(): the value in plain ASCII ('Café' → 'Cafe', 'Ελληνικά' → 'Ellinika'), as for English. */
  ascii: (v: string): string => toAscii(v),
  /**
   * Laravel's Str::slug(): transliterated to ASCII first (unless `language` is null), '@' read as 'at', then lower-cased
   * letters and digits joined by the separator: 'Café crème' → 'cafe-creme'. What has no ASCII form is dropped.
   */
  slug: (title: string, separator = '-', language: 'en' | null = 'en', dictionary: Readonly<Record<string, string>> = { '@': 'at' }): string => {
    let value = language === null ? title : toAscii(title)
    const flip = separator === '-' ? '_' : '-'
    value = value.replace(new RegExp(`[${escapeClass(flip)}]+`, 'gu'), separator)
    for (const [key, word] of Object.entries(dictionary)) value = value.replaceAll(key, `${separator}${word}${separator}`)
    value = value.toLowerCase().replace(new RegExp(`[^${escapeClass(separator)}\\p{L}\\p{N}\\s]+`, 'gu'), '')
    value = value.replace(new RegExp(`[${escapeClass(separator)}\\s]+`, 'gu'), separator)
    return trimCharacters(value, separator)
  },
  plural: (v: string, count = 2) => pluralize(v, count),
  singular: (v: string) => pluralize.singular(v),
  random: (length = 16) => {
    let out = ''
    while (out.length < length) {
      for (const byte of randomBytes(length)) {
        if (byte < 248 && out.length < length) out += ALPHANUM[byte % 62] // 248 = 62*4, avoids modulo bias
      }
    }
    return out
  },
  uuid: () => randomUUID(),
  /**
   * A version 7 UUID (RFC 9562): the time in milliseconds first, so ids from later milliseconds sort after earlier ones
   * (within one millisecond the order is random). Throws a TypeError for a time before 1970, after 10889 or invalid.
   */
  uuid7: (time: Date = new Date()): string => {
    const ms = timestamp48(time)
    const bytes = randomBytes(16)
    bytes.writeUIntBE(ms, 0, 6)
    bytes[6] = 0x70 | (bytes[6]! & 0x0f)
    bytes[8] = 0x80 | (bytes[8]! & 0x3f)
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  },
  /**
   * A ULID: 26 upper-case Crockford characters, ten for the time in milliseconds and sixteen random, so ids from later
   * milliseconds sort after earlier ones. Throws a TypeError for a time before 1970, after 10889 or invalid.
   */
  ulid: (time: Date = new Date()): string => {
    let out = ''
    for (let ms = timestamp48(time), i = 0; i < 10; i++, ms = Math.floor(ms / 32)) out = CROCKFORD[ms % 32]! + out
    let random = BigInt(`0x${randomBytes(10).toString('hex')}`)
    let tail = ''
    for (let i = 0; i < 16; i++, random >>= 5n) tail = CROCKFORD[Number(random & 31n)]! + tail
    return out + tail
  },
  /** Laravel's Str::isUuid(): five groups of hex digits, any version. */
  isUuid: (value: unknown): value is string => typeof value === 'string' && UUID.test(value),
  /** Laravel's Str::isUlid(): 26 Crockford characters in either case, the first at most 7. */
  isUlid: (value: unknown): value is string => typeof value === 'string' && ULID.test(value),
  /** Wildcard match: `*` matches anything; everything else is literal. A pattern is compiled once and kept. */
  is: (pattern: string, value: string) => pattern === value || wildcard(pattern).test(value),
  startsWith: (v: string, needles: string | string[]) => anyOf(needles).some((n) => v.startsWith(n)),
  endsWith: (v: string, needles: string | string[]) => anyOf(needles).some((n) => v.endsWith(n)),
  contains: (v: string, needles: string | string[]) => anyOf(needles).some((n) => v.includes(n)),
  after: (v: string, search: string) => (search === '' || !v.includes(search) ? v : v.slice(v.indexOf(search) + search.length)),
  afterLast: (v: string, search: string) =>
    search === '' || !v.includes(search) ? v : v.slice(v.lastIndexOf(search) + search.length),
  before: (v: string, search: string) => (search === '' || !v.includes(search) ? v : v.slice(0, v.indexOf(search))),
  beforeLast: (v: string, search: string) =>
    search === '' || !v.includes(search) ? v : v.slice(0, v.lastIndexOf(search)),
  between: (v: string, from: string, to: string) => Str.beforeLast(Str.after(v, from), to),
  /** Counts characters (code points), so an emoji is never cut in half. */
  limit: (v: string, limit = 100, end = '...') => {
    const chars = [...v]
    return chars.length <= limit ? v : chars.slice(0, limit).join('').trimEnd() + end
  },
  start: (v: string, prefix: string) => (v.startsWith(prefix) ? v : prefix + v),
  finish: (v: string, cap: string) => (v.endsWith(cap) ? v : v + cap),
}
