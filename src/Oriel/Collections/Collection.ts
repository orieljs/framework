import type { Arrayable, Enumerable } from '@orieljs/contracts'
import { ascending, compare, type Operator } from './compare'

type Getter<T, V = unknown> = (keyof T & string) | ((item: T) => V)

const read = <T>(item: T, getter: Getter<T>): unknown =>
  typeof getter === 'function' ? getter(item) : (item as Record<string, unknown> | null | undefined)?.[getter]

const isArrayable = (v: unknown): v is Arrayable =>
  typeof v === 'object' && v !== null && typeof (v as Arrayable).toArray === 'function'

const numbers = <T>(items: T[], getter?: Getter<T>): number[] =>
  items
    .map((item) => (getter === undefined ? item : read(item, getter)))
    .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))

export class Collection<T> implements Enumerable<T> {
  protected readonly items: T[]

  constructor(items: Iterable<T> = []) {
    this.items = [...items]
  }

  static make<T>(items: Iterable<T> = []): Collection<T> {
    return new Collection(items)
  }

  /** Laravel semantics: callback receives 1..n. */
  static times<T>(count: number, callback: (index: number) => T): Collection<T> {
    return new Collection(Array.from({ length: Math.max(0, count) }, (_, i) => callback(i + 1)))
  }

  [Symbol.iterator](): Iterator<T> {
    return this.items[Symbol.iterator]()
  }

  all(): T[] { return [...this.items] }
  count(): number { return this.items.length }
  isEmpty(): boolean { return this.items.length === 0 }
  isNotEmpty(): boolean { return this.items.length > 0 }
  toArray(): unknown[] { return this.items.map((i) => (isArrayable(i) ? i.toArray() : i)) }
  toJSON(): T[] { return this.all() }
  toJson(): string { return JSON.stringify(this) }

  map<U>(callback: (item: T, index: number) => U): Collection<U> {
    return new Collection(this.items.map(callback))
  }

  flatMap<U>(callback: (item: T, index: number) => U | U[] | Collection<U>): Collection<U> {
    return new Collection(
      this.items.flatMap((item, i) => {
        const out = callback(item, i)
        return out instanceof Collection ? out.all() : (out as U | U[])
      }) as U[],
    )
  }

  filter(callback?: (item: T, index: number) => unknown): Collection<T> {
    return new Collection(this.items.filter(callback ?? ((item) => Boolean(item))))
  }

  reject(callback: (item: T, index: number) => unknown): Collection<T> {
    return new Collection(this.items.filter((item, i) => !callback(item, i)))
  }

  /** Return false from the callback to stop. */
  each(callback: (item: T, index: number) => unknown): this {
    for (let i = 0; i < this.items.length; i++) if (callback(this.items[i]!, i) === false) break
    return this
  }

  reduce<U>(callback: (carry: U, item: T, index: number) => U, initial: U): U {
    return this.items.reduce(callback, initial)
  }

  first(): T | undefined
  first<D = undefined>(callback: (item: T, index: number) => unknown, defaultValue?: D): T | D
  first<D>(callback?: (item: T, index: number) => unknown, defaultValue?: D): T | D | undefined {
    if (!callback) return this.items[0]
    const index = this.items.findIndex(callback)
    return index === -1 ? defaultValue : this.items[index]
  }

  last(): T | undefined
  last<D = undefined>(callback: (item: T, index: number) => unknown, defaultValue?: D): T | D
  last<D>(callback?: (item: T, index: number) => unknown, defaultValue?: D): T | D | undefined {
    if (!callback) return this.items.at(-1)
    const index = this.items.findLastIndex(callback)
    return index === -1 ? defaultValue : this.items[index]
  }

  where(key: Getter<T>, value: unknown): Collection<T>
  where(key: Getter<T>, operator: Operator, value: unknown): Collection<T>
  where(key: Getter<T>, operatorOrValue: unknown, value?: unknown): Collection<T> {
    const [op, expected] = arguments.length === 2 ? (['=', operatorOrValue] as const) : [operatorOrValue as Operator, value]
    return this.filter((item) => compare(read(item, key), op, expected))
  }

  firstWhere(key: Getter<T>, value: unknown): T | undefined
  firstWhere(key: Getter<T>, operator: Operator, value: unknown): T | undefined
  firstWhere(key: Getter<T>, operatorOrValue: unknown, value?: unknown): T | undefined {
    const [op, expected] = arguments.length === 2 ? (['=', operatorOrValue] as const) : [operatorOrValue as Operator, value]
    return this.items.find((item) => compare(read(item, key), op, expected))
  }

  whereIn(key: Getter<T>, values: readonly unknown[]): Collection<T> {
    const set = new Set(values)
    return this.filter((item) => set.has(read(item, key)))
  }

  whereNotIn(key: Getter<T>, values: readonly unknown[]): Collection<T> {
    const set = new Set(values)
    return this.filter((item) => !set.has(read(item, key)))
  }

  pluck<K extends keyof T & string>(key: K): Collection<T[K]> {
    return this.map((item) => read(item, key) as T[K])
  }

  keyBy(key: Getter<T>): Record<string, T> {
    return Object.fromEntries(this.items.map((item) => [String(read(item, key)), item]))
  }

  groupBy(key: Getter<T>): Record<string, Collection<T>> {
    const groups: Record<string, Collection<T>> = {}
    for (const item of this.items) (groups[String(read(item, key))] ??= new Collection<T>()).push(item)
    return groups
  }

  mapWithKeys<V>(callback: (item: T, index: number) => readonly [string, V]): Record<string, V> {
    return Object.fromEntries(this.items.map(callback))
  }

  sortBy(key: Getter<T>, direction: 'asc' | 'desc' = 'asc'): Collection<T> {
    const sign = direction === 'asc' ? 1 : -1
    return new Collection(
      this.items
        .map((item, index) => ({ item, index, value: read(item, key) }))
        .sort((a, b) => {
          const aNil = a.value === null || a.value === undefined
          const bNil = b.value === null || b.value === undefined
          if (aNil || bNil) return aNil === bNil ? a.index - b.index : aNil ? 1 : -1 // nulls last both ways
          return sign * ascending(a.value, b.value) || a.index - b.index
        })
        .map((x) => x.item),
    )
  }

  sortByDesc(key: Getter<T>): Collection<T> {
    return this.sortBy(key, 'desc')
  }

  sum(key?: Getter<T>): number { return numbers(this.items, key).reduce((a, b) => a + b, 0) }
  avg(key?: Getter<T>): number | undefined {
    const values = numbers(this.items, key)
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined
  }
  min(key?: Getter<T>): number | undefined {
    const values = numbers(this.items, key)
    return values.length ? Math.min(...values) : undefined
  }
  max(key?: Getter<T>): number | undefined {
    const values = numbers(this.items, key)
    return values.length ? Math.max(...values) : undefined
  }

  unique(key?: Getter<T>): Collection<T> {
    const seen = new Set<unknown>()
    return this.filter((item) => {
      const v = key === undefined ? item : read(item, key)
      if (seen.has(v)) return false
      seen.add(v)
      return true
    })
  }

  chunk(size: number): Collection<Collection<T>> {
    if (size <= 0) return new Collection()
    const chunks: Collection<T>[] = []
    for (let i = 0; i < this.items.length; i += size) chunks.push(new Collection(this.items.slice(i, i + size)))
    return new Collection(chunks)
  }

  /** Negative count takes from the end. */
  take(count: number): Collection<T> {
    return new Collection(count < 0 ? this.items.slice(count) : this.items.slice(0, count))
  }
  skip(count: number): Collection<T> { return new Collection(this.items.slice(count)) }
  slice(offset: number, length?: number): Collection<T> {
    return new Collection(this.items.slice(offset, length === undefined ? undefined : offset + length))
  }
  values(): Collection<T> { return new Collection(this.items) }

  contains(key: keyof T & string, value: unknown): boolean
  contains(callback: (item: T) => boolean): boolean
  contains(value: unknown): boolean
  contains(keyOrValue: unknown, value?: unknown): boolean {
    if (arguments.length === 2) return this.items.some((item) => read(item, keyOrValue as keyof T & string) === value)
    if (typeof keyOrValue === 'function') return this.items.some(keyOrValue as (item: T) => boolean)
    return this.items.includes(keyOrValue as T)
  }

  /** Mutates, like Laravel. */
  push(...values: T[]): this {
    this.items.push(...values)
    return this
  }

  concat(values: Iterable<T>): Collection<T> {
    return new Collection([...this.items, ...values])
  }

  partition(callback: (item: T, index: number) => unknown): [Collection<T>, Collection<T>] {
    return [this.filter(callback), this.reject(callback)]
  }

  implode(glue: string): string
  implode(key: keyof T & string, glue: string): string
  implode(keyOrGlue: string, glue?: string): string {
    if (glue === undefined) return this.items.join(keyOrGlue)
    return this.items.map((item) => read(item, keyOrGlue as keyof T & string)).join(glue)
  }

  when<U = this>(condition: unknown, callback: (collection: this) => U): U | this {
    return condition ? callback(this) : this
  }

  pipe<U>(callback: (collection: this) => U): U { return callback(this) }

  tap(callback: (collection: this) => void): this {
    callback(this)
    return this
  }
}

export function collect<T>(items: Iterable<T> = []): Collection<T> {
  return new Collection(items)
}
