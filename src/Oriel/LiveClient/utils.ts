/** One `o:` attribute: `o:model-live-debounce-500ms` (or Livewire's `o:model.live.debounce.500ms`). */
export interface Directive {
  name: string
  modifiers: string[]
  value: string
}

/** Parses an attribute name into a directive; modifiers are separated by `-` (TSX) or `.` (plain HTML). */
export function parseDirective(attribute: string, value: string): Directive | undefined {
  if (!attribute.startsWith('o:')) return undefined
  const [name = '', ...modifiers] = attribute.slice(2).split(/[.-]/)
  return { name, modifiers, value }
}

/** Every directive on an element. */
export function directivesOf(el: Element): Directive[] {
  const found: Directive[] = []
  for (const { name, value } of Array.from(el.attributes)) {
    const directive = parseDirective(name, value)
    if (directive !== undefined) found.push(directive)
  }
  return found
}

/** The first directive called `name` on `el`. */
export function directiveOf(el: Element, name: string): Directive | undefined {
  return directivesOf(el).find((directive) => directive.name === name)
}

/** A duration modifier (`500ms`, `5s`) in milliseconds, or `fallback`. */
export function duration(modifiers: string[], fallback: number): number {
  for (const modifier of modifiers) {
    const match = /^(\d+)(ms|s)$/.exec(modifier)
    if (match !== null) return Number(match[1]) * (match[2] === 's' ? 1000 : 1)
  }
  return fallback
}

/** `save`, `add(1, 'two')`, `$set('title', "x")`: the method and its JSON arguments (single quotes allowed). */
export function parseCall(expression: string): { method: string; params: unknown[] } {
  const match = /^\s*([\w$.]+)\s*(?:\(([\s\S]*)\))?\s*$/.exec(expression)
  if (match === null) throw new Error(`Live can't parse [${expression}]: use method or method(arg, …) with JSON arguments.`)
  const args = (match[2] ?? '').trim()
  const json = args.replace(/'((?:[^'\\]|\\.)*)'|"(?:[^"\\]|\\.)*"/g, (token, single: string | undefined) =>
    single === undefined ? token : JSON.stringify(single.replace(/\\'/g, "'")),
  )
  return { method: match[1]!, params: args === '' ? [] : (JSON.parse(`[${json}]`) as unknown[]) }
}

/** Path segments that could reach a prototype (the server rejects the same ones). */
const UNSAFE_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])

/** Reads a dotted path; undefined for a path through a prototype key. */
export function dataGet(target: unknown, path: string): unknown {
  const keys = path.split('.')
  if (keys.some((key) => UNSAFE_SEGMENTS.has(key))) return undefined
  return keys.reduce<unknown>((node, key) => (typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[key] : undefined), target)
}

/** Writes a dotted path, creating objects on the way; a path through a prototype key writes nothing. */
export function dataSet(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.')
  if (keys.some((key) => UNSAFE_SEGMENTS.has(key))) return
  let node = target
  for (const key of keys.slice(0, -1)) {
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {}
    node = node[key] as Record<string, unknown>
  }
  node[keys.at(-1)!] = value
}

type Tuple = [unknown, { s: string }]

const isTuple = (value: unknown): value is Tuple =>
  Array.isArray(value) && value.length === 2 && typeof value[1] === 'object' && value[1] !== null && typeof (value[1] as { s?: unknown }).s === 'string'

/** Snapshot data as plain values (Livewire's extractData): tuples unwrapped, models and dates as their raw value. */
export function extract(value: unknown): unknown {
  if (!isTuple(value)) return value
  const [inner, { s }] = value
  if (s === 'arr' || s === 'clctn') return (inner as unknown[]).map(extract)
  if (s === 'obj') return Object.fromEntries(Object.entries(inner as Record<string, unknown>).map(([key, item]) => [key, extract(item)]))
  if (s === 'u') return undefined
  return inner
}
