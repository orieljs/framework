type Obj = Record<string, unknown>
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor'])
const isWalkable = (v: unknown): v is Obj => typeof v === 'object' && v !== null
const segments = (key: string) => key.split('.')

export const Arr = {
  get<T = unknown>(target: unknown, key: string | undefined, defaultValue?: T): T {
    if (key === undefined || key === '') return target as T
    let current: unknown = target
    for (const segment of segments(key)) {
      if (!isWalkable(current) || !Object.hasOwn(current, segment)) return defaultValue as T
      current = current[segment]
    }
    return current as T
  },

  has(target: unknown, key: string): boolean {
    const missing = Symbol('missing')
    return Arr.get(target, key, missing) !== missing
  },

  set(target: Obj, key: string, value: unknown): Obj {
    const parts = segments(key)
    if (parts.some((p) => FORBIDDEN.has(p))) throw new Error(`Refusing to set unsafe key "${key}"`)
    let current: Obj = target
    parts.slice(0, -1).forEach((segment) => {
      if (!isWalkable(current[segment])) current[segment] = {}
      current = current[segment] as Obj
    })
    current[parts.at(-1)!] = value
    return target
  },

  forget(target: Obj, key: string): void {
    const parts = segments(key)
    const parent = parts.length === 1 ? target : Arr.get<unknown>(target, parts.slice(0, -1).join('.'))
    if (isWalkable(parent)) delete parent[parts.at(-1)!]
  },

  dot(target: Obj, prefix = ''): Obj {
    const out: Obj = {}
    for (const [k, v] of Object.entries(target)) {
      const path = prefix + k
      if (isWalkable(v) && Object.keys(v).length > 0) Object.assign(out, Arr.dot(v as Obj, `${path}.`))
      else out[path] = v
    }
    return out
  },

  undot(flat: Obj): Obj {
    const out: Obj = {}
    for (const [k, v] of Object.entries(flat)) Arr.set(out, k, v)
    return out
  },

  only<T extends Obj>(target: T, keys: string[]): Partial<T> {
    return Object.fromEntries(keys.filter((k) => Object.hasOwn(target, k)).map((k) => [k, target[k]])) as Partial<T>
  },

  except<T extends Obj>(target: T, keys: string[]): Partial<T> {
    const skip = new Set(keys)
    return Object.fromEntries(Object.entries(target).filter(([k]) => !skip.has(k))) as Partial<T>
  },

  wrap<T>(value: T | T[] | null | undefined): T[] {
    if (value === null || value === undefined) return []
    return Array.isArray(value) ? value : [value]
  },

  first<T, D = undefined>(items: readonly T[], predicate?: (item: T, index: number) => boolean, defaultValue?: D): T | D {
    const index = predicate ? items.findIndex(predicate) : items.length > 0 ? 0 : -1
    return index === -1 ? (defaultValue as D) : items[index]!
  },

  last<T, D = undefined>(items: readonly T[], predicate?: (item: T, index: number) => boolean, defaultValue?: D): T | D {
    const index = predicate ? items.findLastIndex(predicate) : items.length - 1
    return index === -1 ? (defaultValue as D) : items[index]!
  },
}
