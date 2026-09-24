import { randomBytes, randomUUID } from 'node:crypto'
import pluralize from 'pluralize'

const words = (value: string): string[] =>
  value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean)

const ALPHANUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const anyOf = (needles: string | string[]) => (Array.isArray(needles) ? needles : [needles]).filter((n) => n !== '')

export const Str = {
  ucfirst: (v: string) => v.charAt(0).toUpperCase() + v.slice(1),
  lcfirst: (v: string) => v.charAt(0).toLowerCase() + v.slice(1),
  studly: (v: string) => words(v).map((w) => Str.ucfirst(w.toLowerCase())).join(''),
  camel: (v: string) => Str.lcfirst(Str.studly(v)),
  snake: (v: string, delimiter = '_') => words(v).map((w) => w.toLowerCase()).join(delimiter),
  kebab: (v: string) => Str.snake(v, '-'),
  title: (v: string) => v.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()),
  slug: (v: string, separator = '-') =>
    v
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z\d]+/g, separator)
      .replace(new RegExp(`^${escapeRegex(separator)}+|${escapeRegex(separator)}+$`, 'g'), ''),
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
  /** Wildcard match: `*` matches anything; everything else is literal. */
  is: (pattern: string, value: string) =>
    pattern === value || new RegExp(`^${pattern.split('*').map(escapeRegex).join('.*')}$`, 's').test(value),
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
  limit: (v: string, limit = 100, end = '...') => (v.length <= limit ? v : v.slice(0, limit).trimEnd() + end),
  start: (v: string, prefix: string) => (v.startsWith(prefix) ? v : prefix + v),
  finish: (v: string, cap: string) => (v.endsWith(cap) ? v : v + cap),
}
