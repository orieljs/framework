/** Helpers for request input: PHP-style bracket keys, safe cloning (no prototype pollution) and blank checks. */

import { HttpException } from './errors'

type Tree = Record<string, unknown>

/** PHP's max_input_nesting_level: a key may have 64 bracket levels. */
const MAX_INPUT_NESTING = 64

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor'])

/** Keys PHP treats as integers: '0', '7', '42' (not '07' or '-1'). */
const INTEGER_KEY = /^(?:0|[1-9]\d*)$/

// Duplicated in Routing's BaseUrlGenerator.ts on purpose: Http, Routing and Pipeline may not import each other.
export const isPlainObject = (value: unknown): value is Tree => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** 'user[name]' → ['user', 'name']; 'tags[]' → ['tags', '']; a malformed key stays whole. */
export function parseBracketKey(name: string): string[] {
  const open = name.indexOf('[')
  if (open <= 0 || !name.endsWith(']')) return [name]
  const segments = [name.slice(0, open)]
  const rest = name.slice(open)
  const matches = rest.match(/\[[^[\]]*\]/g)
  if (matches === null || matches.join('') !== rest) return [name]
  for (const match of matches) segments.push(match.slice(1, -1))
  return segments
}

/** Objects whose keys are exactly 0..n-1 become arrays, recursively (PHP arrays → JS lists). */
export function normalizeLists(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeLists)
  if (!isPlainObject(value)) return value
  const keys = Object.keys(value)
  const out: Tree = {}
  for (const key of keys) out[key] = normalizeLists(value[key])
  if (keys.length > 0 && keys.every((key, index) => key === String(index))) return keys.map((key) => out[key])
  return out
}

/**
 * Builds nested input from flat form entries, PHP style: 'user[name]', 'tags[]', 'a[b][]'.
 * Keys containing __proto__/prototype/constructor are dropped. A key with more than 64 bracket levels (PHP's
 * max_input_nesting_level) is a 400.
 */
export function fromEntries(entries: Iterable<readonly [string, unknown]>): Tree {
  const root: Tree = {}
  // The next '[]' index per node, kept as PHP does (one past the highest integer key) so appending stays O(1).
  const nextIndex = new WeakMap<Tree, number>()
  for (const [name, value] of entries) {
    const segments = parseBracketKey(name)
    if (segments.length - 1 > MAX_INPUT_NESTING) throw new HttpException(400, 'The request input is nested too deeply.')
    if (segments.some((segment) => FORBIDDEN.has(segment))) continue
    let node = root
    for (let i = 0; i < segments.length; i++) {
      let segment = segments[i]!
      const next = nextIndex.get(node) ?? 0
      if (segment === '') {
        segment = String(next)
        nextIndex.set(node, next + 1)
      } else if (INTEGER_KEY.test(segment) && Number(segment) >= next) {
        nextIndex.set(node, Number(segment) + 1)
      }
      if (i === segments.length - 1) {
        node[segment] = value
        break
      }
      if (!isPlainObject(node[segment])) node[segment] = {}
      node = node[segment] as Tree
    }
  }
  return normalizeLists(root) as Tree
}

/** Deep copy of parsed JSON without dangerous keys (JSON.parse creates an own "__proto__" property). */
export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize)
  if (!isPlainObject(value)) return value
  const out: Tree = {}
  for (const [key, item] of Object.entries(value)) if (!FORBIDDEN.has(key)) out[key] = sanitize(item)
  return out
}

/** array_replace_recursive: `override` wins, nested plain objects merge. */
export function mergeRecursive(base: Tree, override: Tree): Tree {
  const out: Tree = { ...base }
  for (const [key, value] of Object.entries(override)) {
    if (FORBIDDEN.has(key)) continue
    const current = out[key]
    out[key] =
      (isPlainObject(current) || Array.isArray(current)) && (isPlainObject(value) || Array.isArray(value))
        ? normalizeLists(mergeRecursive({ ...current } as Tree, { ...value } as Tree))
        : value
  }
  return out
}

/** Laravel's blank(): null, undefined, whitespace-only strings, and empty arrays/objects. */
export function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  if (isPlainObject(value)) return Object.keys(value).length === 0
  return false
}

/** Applies `transform(dottedKey, value)` to every scalar leaf, inside nested objects and lists; the result replaces the leaf. */
export function transformLeaves(tree: Tree, transform: (key: string, value: unknown) => unknown, prefix = ''): Tree {
  const out: Tree = {}
  for (const [key, value] of Object.entries(tree)) out[key] = transformValue(`${prefix}${key}`, value, transform)
  return out
}

function transformValue(path: string, value: unknown, transform: (key: string, value: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item, index) => transformValue(`${path}.${index}`, item, transform))
  if (isPlainObject(value)) return transformLeaves(value, transform, `${path}.`)
  return transform(path, value)
}
