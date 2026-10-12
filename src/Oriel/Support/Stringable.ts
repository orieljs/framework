import { Collection } from '@orieljs/collections'
import { Str } from './Str'

/** Laravel's Str::INVISIBLE_CHARACTERS, which trim() removes along with whitespace. */
const INVISIBLE =
  '\\u0009\\u0020\\u00a0\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u2000-\\u200f\\u202f\\u205f\\u2060-\\u2065\\u206a-\\u206f' +
  '\\u3000\\u2800\\u3164\\ufeff\\uffa0\\u{1d159}\\u{1d173}-\\u{1d17a}\\u{e0020}'
const LEADING = new RegExp(`^[\\s\\0\\v${INVISIBLE}]+`, 'u')
const TRAILING = new RegExp(`[\\s\\0\\v${INVISIBLE}]+$`, 'u')
const TRUE_VALUES = new Set(['1', 'true', 'on', 'yes'])

const startTrimmed = (value: string, characters: string): string => {
  let start = 0
  while (start < value.length && characters.includes(value[start]!)) start++
  return value.slice(start)
}

const endTrimmed = (value: string, characters: string): string => {
  let end = value.length
  while (end > 0 && characters.includes(value[end - 1]!)) end--
  return value.slice(0, end)
}

/**
 * Laravel's Stringable: a string with Str's helpers as chainable methods, each returning a new Stringable.
 * `Str.of(' Café ').trim().slug().toString()` is 'cafe'; `request().string('q')` returns one. It prints as its string.
 */
export class Stringable {
  readonly #value: string

  constructor(value = '') {
    this.#value = value
  }

  after(search: string): Stringable {
    return new Stringable(Str.after(this.#value, search))
  }

  afterLast(search: string): Stringable {
    return new Stringable(Str.afterLast(this.#value, search))
  }

  append(...values: string[]): Stringable {
    return new Stringable(this.#value + values.join(''))
  }

  ascii(): Stringable {
    return new Stringable(Str.ascii(this.#value))
  }

  before(search: string): Stringable {
    return new Stringable(Str.before(this.#value, search))
  }

  beforeLast(search: string): Stringable {
    return new Stringable(Str.beforeLast(this.#value, search))
  }

  between(from: string, to: string): Stringable {
    return new Stringable(Str.between(this.#value, from, to))
  }

  camel(): Stringable {
    return new Stringable(Str.camel(this.#value))
  }

  contains(needles: string | string[]): boolean {
    return Str.contains(this.#value, needles)
  }

  endsWith(needles: string | string[]): boolean {
    return Str.endsWith(this.#value, needles)
  }

  /** The same string as `value` (a string or another Stringable). */
  exactly(value: string | Stringable): boolean {
    return this.#value === String(value)
  }

  /** The parts between the delimiters, as a Collection (PHP's explode()). */
  explode(delimiter: string): Collection<string> {
    return new Collection(this.#value.split(delimiter))
  }

  finish(cap: string): Stringable {
    return new Stringable(Str.finish(this.#value, cap))
  }

  /** Wildcard match, as Str.is(): `*` matches anything. */
  is(pattern: string): boolean {
    return Str.is(pattern, this.#value)
  }

  isEmpty(): boolean {
    return this.#value === ''
  }

  isNotEmpty(): boolean {
    return this.#value !== ''
  }

  kebab(): Stringable {
    return new Stringable(Str.kebab(this.#value))
  }

  lcfirst(): Stringable {
    return new Stringable(Str.lcfirst(this.#value))
  }

  /** The number of characters (code points, as PHP's mb_strlen()). */
  length(): number {
    return [...this.#value].length
  }

  limit(limit = 100, end = '...'): Stringable {
    return new Stringable(Str.limit(this.#value, limit, end))
  }

  lower(): Stringable {
    return new Stringable(this.#value.toLowerCase())
  }

  /** Strips whitespace and invisible characters from the start, or the characters given. */
  ltrim(characters?: string): Stringable {
    return new Stringable(characters === undefined ? this.#value.replace(LEADING, '') : startTrimmed(this.#value, characters))
  }

  plural(count = 2): Stringable {
    return new Stringable(Str.plural(this.#value, count))
  }

  prepend(...values: string[]): Stringable {
    return new Stringable(values.join('') + this.#value)
  }

  /** Replaces every occurrence of the search string (or of each of several) with `replace`. */
  replace(search: string | string[], replace: string): Stringable {
    let value = this.#value
    for (const needle of [search].flat()) if (needle !== '') value = value.replaceAll(needle, replace)
    return new Stringable(value)
  }

  /** Strips whitespace and invisible characters from the end, or the characters given. */
  rtrim(characters?: string): Stringable {
    return new Stringable(characters === undefined ? this.#value.replace(TRAILING, '') : endTrimmed(this.#value, characters))
  }

  singular(): Stringable {
    return new Stringable(Str.singular(this.#value))
  }

  slug(separator = '-'): Stringable {
    return new Stringable(Str.slug(this.#value, separator))
  }

  snake(delimiter = '_'): Stringable {
    return new Stringable(Str.snake(this.#value, delimiter))
  }

  start(prefix: string): Stringable {
    return new Stringable(Str.start(this.#value, prefix))
  }

  startsWith(needles: string | string[]): boolean {
    return Str.startsWith(this.#value, needles)
  }

  studly(): Stringable {
    return new Stringable(Str.studly(this.#value))
  }

  title(): Stringable {
    return new Stringable(Str.title(this.#value))
  }

  /** PHP's filter_var(FILTER_VALIDATE_BOOLEAN): '1', 'true', 'on' and 'yes' (any case, trimmed) are true. */
  toBoolean(): boolean {
    return TRUE_VALUES.has(this.#value.trim().toLowerCase())
  }

  /** PHP's floatval(): the leading number, else 0. */
  toFloat(): number {
    const parsed = Number.parseFloat(this.#value)
    return Number.isNaN(parsed) ? 0 : parsed
  }

  /** PHP's intval(): the leading digits, else 0. */
  toInteger(): number {
    const parsed = Number.parseInt(this.#value.trim(), 10)
    return Number.isNaN(parsed) ? 0 : parsed
  }

  toJSON(): string {
    return this.#value
  }

  toString(): string {
    return this.#value
  }

  /** Strips whitespace and invisible characters from both ends (Laravel's Str::trim()), or the characters given. */
  trim(characters?: string): Stringable {
    return this.ltrim(characters).rtrim(characters)
  }

  ucfirst(): Stringable {
    return new Stringable(Str.ucfirst(this.#value))
  }

  upper(): Stringable {
    return new Stringable(this.#value.toUpperCase())
  }

  value(): string {
    return this.#value
  }
}
