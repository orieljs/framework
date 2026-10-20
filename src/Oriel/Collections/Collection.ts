import type { Arrayable, Enumerable } from '@orieljs/contracts'
import { ascending, compare, type Operator } from './compare'
import { ItemNotFoundError, MultipleItemsFoundError } from './errors'
import { LazyCollection } from './LazyCollection'

type Getter<T, V = unknown> = (keyof T & string) | ((item: T) => V)
type Predicate<T> = (item: T, index: number) => unknown
/** A class whose instances whereInstanceOf() keeps. */
type ClassOf<I = unknown> = abstract new (...args: never) => I

/** One step of sortBy([...]): a key, [key, direction], or a comparator. */
type SortStep<T> = (keyof T & string) | readonly [Getter<T>, ('asc' | 'desc')?] | ((a: T, b: T) => number)
/** One level of flatten(1): arrays and collections give their items, anything else stays. */
type Flat1<T> = T extends Collection<infer U> ? U : T extends readonly (infer U)[] ? U : T
/** flatten(): the leaves of nested arrays and collections. */
type Flat<T> = T extends Collection<infer U> ? Flat<U> : T extends readonly (infer U)[] ? Flat<U> : T
/**
 * The item type of a collection type. Methods whose result type depends on the item type through a conditional type
 * (collapse(), flatten()) take it from their `this` type instead of T, so Collection<T> stays covariant in T.
 */
type ItemOf<C> = C extends Collection<infer U> ? U : never
/**
 * The arguments mapSpread()/eachSpread() pass: a tuple's items, then the index; an array's or a collection's items
 * (the index is still passed last, but isn't in the type, which can't place it after a list of unknown length).
 */
type SpreadArgs<I> = I extends Collection<infer V> ? V[] : I extends readonly unknown[] ? (number extends I['length'] ? I : [...I, number]) : never
/** What when()/unless() return: the callback's result, or the collection when it returns nothing. */
type Outcome<U> = Exclude<U, void | undefined | null>
/** The type names ensure() accepts besides classes: typeof's, plus 'null' and 'array'. */
type TypeName = 'string' | 'number' | 'bigint' | 'boolean' | 'symbol' | 'undefined' | 'function' | 'object' | 'null' | 'array'
type TypeOfName<N> = N extends 'string' ? string : N extends 'number' ? number : N extends 'bigint' ? bigint
  : N extends 'boolean' ? boolean : N extends 'symbol' ? symbol : N extends 'undefined' ? undefined
  : N extends 'function' ? (...args: never[]) => unknown : N extends 'object' ? object : N extends 'null' ? null
  : N extends 'array' ? unknown[] : never
type Ensured<E> = E extends TypeName ? TypeOfName<E> : E extends ClassOf<infer I> ? I : never
/** The item types of crossJoin()'s lists. */
type ItemsOf<L extends readonly Iterable<unknown>[]> = { [K in keyof L]: L[K] extends Iterable<infer U> ? U : never }

const read = <T>(item: T, getter: Getter<T>): unknown =>
  typeof getter === 'function' ? getter(item) : (item as Record<string, unknown> | null | undefined)?.[getter]

const isArrayable = (v: unknown): v is Arrayable =>
  typeof v === 'object' && v !== null && typeof (v as Arrayable).toArray === 'function'

const numbers = <T>(items: T[], getter?: Getter<T>): number[] =>
  items
    .map((item) => (getter === undefined ? item : read(item, getter)))
    .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))

const isNil = (value: unknown): boolean => value === null || value === undefined

/** A callback as it is, or an equality test for a value (strict). */
const predicateFor = <T>(value: unknown): Predicate<T> =>
  typeof value === 'function' ? (value as Predicate<T>) : (item) => item === value

/** PHP's round() for the percentage: half away from zero, without binary drift (33.335 → 33.34). */
const roundTo = (value: number, precision: number): number => Number(`${Math.round(Number(`${value}e${precision}`))}e-${precision}`)

/** get_debug_type() in JavaScript terms: 'null', 'array', the class name of an object, or typeof. */
const typeNameOf = (value: unknown): string => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'object') return (value as object).constructor?.name ?? 'object'
  return typeof value
}

const isIndex = (index: number, length: number): boolean => Number.isInteger(index) && index >= 0 && index < length

/** The sortBy() comparison: nulls last both ways (Oriel's order; Laravel puts them first ascending), then the value. */
function compareBy<T>(a: T, b: T, key: Getter<T>, direction: 'asc' | 'desc'): number {
  const left = read(a, key)
  const right = read(b, key)
  const leftNil = isNil(left)
  const rightNil = isNil(right)
  if (leftNil || rightNil) return leftNil === rightNil ? 0 : leftNil ? 1 : -1
  return (direction === 'asc' ? 1 : -1) * ascending(left, right)
}

/** Arr::flatten(): arrays and collections are opened up to `depth` levels. */
function flattenItems(items: readonly unknown[], depth: number): unknown[] {
  const result: unknown[] = []
  for (const value of items) {
    const item = value instanceof Collection ? value.all() : value
    if (!Array.isArray(item)) result.push(item)
    else if (depth <= 1) result.push(...item)
    else result.push(...flattenItems(item, depth - 1))
  }
  return result
}

/** Laravel's operatorForWhere(): a key alone keeps truthy values; key + value compares with `=`; key + operator + value. */
function whereCondition<T>(args: readonly unknown[]): (item: T) => boolean {
  const [key, operatorOrValue, value] = args as [Getter<T>, unknown, unknown]
  if (args.length === 1) return (item) => Boolean(read(item, key))
  if (args.length === 2) return (item) => compare(read(item, key), '=', operatorOrValue)
  return (item) => compare(read(item, key), operatorOrValue as Operator, value)
}

/** Values in first-seen order, deduplicated with `equal`. */
function uniqueWith<V>(values: readonly V[], equal: (a: V, b: V) => boolean): V[] {
  const result: V[] = []
  for (const value of values) if (!result.some((seen) => equal(seen, value))) result.push(value)
  return result
}

const loose = (a: unknown, b: unknown): boolean => a == b
const strict = (a: unknown, b: unknown): boolean => a === b

/**
 * Laravel's Collection over a list. Methods that return the same items return the receiver's class (a subclass keeps
 * its class); methods that change the items return a base Collection. `out T`: a Collection<Dog> is a
 * Collection<Animal>, so no member may use T contravariantly (callbacks of T are checked as method parameters).
 */
export class Collection<out T> implements Enumerable<T> {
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

  /** The numbers from `from` to `to`, inclusive, counting up or down by `step` (PHP's range()). */
  static range(from: number, to: number, step = 1): Collection<number> {
    if (step === 0) throw new RangeError('range(): Argument #3 ($step) cannot be 0')
    const size = Math.abs(step)
    const numbers: number[] = []
    if (from <= to) for (let n = from; n <= to; n += size) numbers.push(n)
    else for (let n = from; n >= to; n -= size) numbers.push(n)
    return new Collection(numbers)
  }

  /** A collection of the value: an array's or collection's items, nothing for null or undefined, else [value]. */
  static wrap<T>(value: Collection<T>): Collection<T>
  static wrap<T>(value: readonly T[]): Collection<T>
  static wrap<T>(value: T | null | undefined): Collection<NonNullable<T>>
  static wrap(value: unknown): Collection<unknown> {
    if (value instanceof Collection) return new Collection(value.all())
    if (Array.isArray(value)) return new Collection(value)
    return new Collection(isNil(value) ? [] : [value])
  }

  /** A collection's items as an array; anything else as it is. */
  static unwrap<T>(value: Collection<T>): T[]
  static unwrap<V>(value: V): V
  static unwrap(value: unknown): unknown {
    return value instanceof Collection ? value.all() : value
  }

  static empty<T = never>(): Collection<T> {
    return new Collection<T>()
  }

  /** The decoded JSON: an array's items, nothing for null, else the one value. */
  static fromJson<T = unknown>(json: string): Collection<T> {
    return Collection.wrap(JSON.parse(json) as T | T[] | null) as Collection<T>
  }

  /** A new collection of the receiver's class (a subclass keeps its class through filter(), sortBy(), …). */
  protected newInstance(items: Iterable<T> = []): this {
    return new (this.constructor as new (items: Iterable<T>) => this)(items)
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

  // ---------------------------------------------------------------- reading by position

  /** The item at an index, or the default (a function default is called). */
  get(index: number): T | undefined
  get<D>(index: number, defaultValue: D | (() => D)): T | D
  get<D>(index: number, defaultValue?: D | (() => D)): T | D | undefined {
    if (Number.isInteger(index) && index >= 0 && index < this.items.length) return this.items[index]
    return typeof defaultValue === 'function' ? (defaultValue as () => D)() : defaultValue
  }

  /** Whether every given index exists. */
  has(...indexes: Array<number | readonly number[]>): boolean {
    return indexes.flat().every((index) => Number.isInteger(index) && index >= 0 && index < this.items.length)
  }

  /** Whether any of the given indexes exists. */
  hasAny(...indexes: Array<number | readonly number[]>): boolean {
    if (this.isEmpty()) return false
    return indexes.flat().some((index) => this.has(index))
  }

  /** The index of the first item equal to the value (loosely, unless strict) or passing the callback; false when none. */
  search(callback: Predicate<T>): number | false
  search(value: T, strict?: boolean): number | false
  search(value: unknown, strict = false): number | false {
    const index = typeof value === 'function'
      ? this.items.findIndex(value as Predicate<T>)
      : this.items.findIndex((item) => (strict ? item === value : item == value))
    return index === -1 ? false : index
  }

  /** The item before the first match of search(). */
  before(callback: Predicate<T>): T | undefined
  before(value: T, strict?: boolean): T | undefined
  before(value: unknown, strict = false): T | undefined {
    const index = this.search(value as T, strict)
    return index === false || index === 0 ? undefined : this.items[index - 1]
  }

  /** The item after the first match of search(). */
  after(callback: Predicate<T>): T | undefined
  after(value: T, strict?: boolean): T | undefined
  after(value: unknown, strict = false): T | undefined {
    const index = this.search(value as T, strict)
    return index === false ? undefined : this.items[index + 1]
  }

  /** The key's value on the first item where it is truthy, or the default. */
  value<K extends keyof T & string>(key: K): NonNullable<T[K]> | undefined
  value<K extends keyof T & string, D>(key: K, defaultValue: D | (() => D)): NonNullable<T[K]> | D
  value<K extends keyof T & string, D>(key: K, defaultValue?: D | (() => D)): unknown {
    const item = this.items.find((candidate) => Boolean(read(candidate, key)))
    if (item !== undefined) return read(item, key)
    return typeof defaultValue === 'function' ? (defaultValue as () => D)() : defaultValue
  }

  // ---------------------------------------------------------------- testing the items

  /** Whether every item passes the callback, has a truthy key, or meets a where condition. Empty is true. */
  every(callback: Predicate<T>): boolean
  every(key: keyof T & string): boolean
  every(key: Getter<T>, value: unknown): boolean
  every(key: Getter<T>, operator: Operator, value: unknown): boolean
  every(...args: unknown[]): boolean {
    if (args.length === 1 && typeof args[0] === 'function') return this.items.every(args[0] as Predicate<T>)
    const condition = whereCondition<T>(args)
    return this.items.every((item) => condition(item))
  }

  /**
   * Whether an item is the value (strictly), passes the callback, has the key's value (strictly), or meets a where
   * condition (key, operator, value).
   */
  contains(key: keyof T & string, value: unknown): boolean
  contains(key: Getter<T>, operator: Operator, value: unknown): boolean
  contains(callback: (item: T) => boolean): boolean
  contains(value: unknown): boolean
  contains(keyOrValue: unknown, operatorOrValue?: unknown, value?: unknown): boolean {
    if (arguments.length === 3) return this.items.some(whereCondition<T>([keyOrValue, operatorOrValue, value]))
    if (arguments.length === 2) return this.items.some((item) => read(item, keyOrValue as keyof T & string) === operatorOrValue)
    if (typeof keyOrValue === 'function') return this.items.some(keyOrValue as (item: T) => boolean)
    return this.items.includes(keyOrValue as T)
  }

  /** contains() under Laravel's other name. */
  some(key: keyof T & string, value: unknown): boolean
  some(key: Getter<T>, operator: Operator, value: unknown): boolean
  some(callback: (item: T) => boolean): boolean
  some(value: unknown): boolean
  some(...args: unknown[]): boolean {
    return Reflect.apply(this.contains, this, args) as boolean
  }

  /** contains() with strict comparison (contains() already compares values strictly). */
  containsStrict(key: keyof T & string, value: unknown): boolean
  containsStrict(callback: (item: T) => boolean): boolean
  containsStrict(value: unknown): boolean
  containsStrict(...args: unknown[]): boolean {
    return Reflect.apply(this.contains, this, args) as boolean
  }

  doesntContain(key: keyof T & string, value: unknown): boolean
  doesntContain(key: Getter<T>, operator: Operator, value: unknown): boolean
  doesntContain(callback: (item: T) => boolean): boolean
  doesntContain(value: unknown): boolean
  doesntContain(...args: unknown[]): boolean {
    return !(Reflect.apply(this.contains, this, args) as boolean)
  }

  doesntContainStrict(key: keyof T & string, value: unknown): boolean
  doesntContainStrict(callback: (item: T) => boolean): boolean
  doesntContainStrict(value: unknown): boolean
  doesntContainStrict(...args: unknown[]): boolean {
    return !(Reflect.apply(this.contains, this, args) as boolean)
  }

  /** Whether there is exactly one item (that passes the callback). */
  containsOneItem(callback?: Predicate<T>): boolean {
    return (callback ? this.items.filter(callback) : this.items).length === 1
  }

  // ---------------------------------------------------------------- one item or an error

  /** The only item (that matches), or ItemNotFoundError / MultipleItemsFoundError. */
  sole(callback?: Predicate<T>): T
  sole(key: Getter<T>, value: unknown): T
  sole(key: Getter<T>, operator: Operator, value: unknown): T
  sole(...args: unknown[]): T {
    const items = this.matching(args)
    if (items.length === 0) throw new ItemNotFoundError()
    if (items.length > 1) throw new MultipleItemsFoundError(items.length)
    return items[0]!
  }

  /** The first item (that matches), or ItemNotFoundError. */
  firstOrFail(callback?: Predicate<T>): T
  firstOrFail(key: Getter<T>, value: unknown): T
  firstOrFail(key: Getter<T>, operator: Operator, value: unknown): T
  firstOrFail(...args: unknown[]): T {
    const items = this.matching(args)
    if (items.length === 0) throw new ItemNotFoundError()
    return items[0]!
  }

  /** The items a callback or a where condition (sole(), firstOrFail()) selects; every item without arguments. */
  private matching(args: readonly unknown[]): T[] {
    if (args.length === 0 || args[0] === undefined) return this.items
    if (args.length === 1) return this.items.filter(args[0] as Predicate<T>)
    return this.items.filter(whereCondition<T>(args))
  }

  // ---------------------------------------------------------------- transforming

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

  filter(callback?: (item: T, index: number) => unknown): this {
    return this.newInstance(this.items.filter(callback ?? ((item) => Boolean(item))))
  }

  reject(callback: (item: T, index: number) => unknown): this {
    return this.newInstance(this.items.filter((item, i) => !callback(item, i)))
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

  // ---------------------------------------------------------------- where conditions

  /** where('active') keeps truthy values; where('role', 'admin') compares with `=` (loosely); or key, operator, value. */
  where(key: Getter<T>): this
  where(key: Getter<T>, value: unknown): this
  where(key: Getter<T>, operator: Operator, value: unknown): this
  where(...args: unknown[]): this {
    return this.filter(whereCondition<T>(args))
  }

  /** where() with strict comparison (===). */
  whereStrict(key: Getter<T>, value: unknown): this {
    return this.filter((item) => read(item, key) === value)
  }

  firstWhere(key: Getter<T>): T | undefined
  firstWhere(key: Getter<T>, value: unknown): T | undefined
  firstWhere(key: Getter<T>, operator: Operator, value: unknown): T | undefined
  firstWhere(...args: unknown[]): T | undefined {
    return this.items.find(whereCondition<T>(args))
  }

  whereIn(key: Getter<T>, values: readonly unknown[]): this {
    const set = new Set(values)
    return this.filter((item) => set.has(read(item, key)))
  }

  /** whereIn() under Laravel's strict name (whereIn() already compares strictly). */
  whereInStrict(key: Getter<T>, values: readonly unknown[]): this {
    return this.whereIn(key, values)
  }

  whereNotIn(key: Getter<T>, values: readonly unknown[]): this {
    const set = new Set(values)
    return this.filter((item) => !set.has(read(item, key)))
  }

  whereNotInStrict(key: Getter<T>, values: readonly unknown[]): this {
    return this.whereNotIn(key, values)
  }

  /** Items whose key (or the item itself) is null or undefined (a missing key counts as null). */
  whereNull(key?: Getter<T>): this {
    return this.filter((item) => isNil(key === undefined ? item : read(item, key)))
  }

  whereNotNull(key?: Getter<T>): this {
    return this.filter((item) => !isNil(key === undefined ? item : read(item, key)))
  }

  /** Items whose key is within the first and last values, inclusive. */
  whereBetween(key: Getter<T>, values: readonly unknown[]): this {
    return this.where(key, '>=', values[0]).where(key, '<=', values.at(-1))
  }

  whereNotBetween(key: Getter<T>, values: readonly unknown[]): this {
    return this.filter((item) => {
      const value = read(item, key) as number
      return value < (values[0] as number) || value > (values.at(-1) as number)
    })
  }

  /** Items that are instances of the class (or of any of the classes). */
  whereInstanceOf<C extends ClassOf>(type: C | readonly C[]): Collection<InstanceType<C>> {
    const types = [type].flat() as ClassOf[]
    return this.filter((item) => types.some((cls) => item instanceof cls)) as unknown as Collection<InstanceType<C>>
  }

  pluck<K extends keyof T & string>(key: K): Collection<T[K]> {
    return this.map((item) => read(item, key) as T[K])
  }

  keyBy(key: Getter<T>): Record<string, T> {
    return Object.fromEntries(this.items.map((item) => [String(read(item, key)), item]))
  }

  groupBy(key: Getter<T>): Record<string, this> {
    const groups = new Map<string, this>()
    for (const item of this.items) {
      const name = String(read(item, key))
      groups.set(name, (groups.get(name) ?? this.newInstance()).push(item))
    }
    return Object.fromEntries(groups)
  }

  mapWithKeys<V>(callback: (item: T, index: number) => readonly [string, V]): Record<string, V> {
    return Object.fromEntries(this.items.map(callback))
  }

  // ---------------------------------------------------------------- comparing collections

  /** The repeated values (loosely compared), or of a key or a callback: ['a', 'b', 'a'] → ['a']. */
  duplicates(): Collection<T>
  duplicates<K extends keyof T & string>(key: K): Collection<T[K]>
  duplicates<V>(callback: (item: T) => V): Collection<V>
  duplicates(key?: Getter<T>): Collection<unknown> {
    return this.repeated(key, loose)
  }

  /** duplicates() with strict comparison. */
  duplicatesStrict(): Collection<T>
  duplicatesStrict<K extends keyof T & string>(key: K): Collection<T[K]>
  duplicatesStrict<V>(callback: (item: T) => V): Collection<V>
  duplicatesStrict(key?: Getter<T>): Collection<unknown> {
    return this.repeated(key, strict)
  }

  /** Laravel's duplicates(): each value after the first of its kind. */
  private repeated(key: Getter<T> | undefined, equal: (a: unknown, b: unknown) => boolean): Collection<unknown> {
    const values = this.items.map((item) => (key === undefined ? item : read(item, key)))
    const unique = uniqueWith(values, equal)
    const duplicates: unknown[] = []
    for (const value of values) {
      if (unique.length && equal(value, unique[0])) unique.shift()
      else duplicates.push(value)
    }
    return new Collection(duplicates)
  }

  /** The items that aren't in the given items (strict comparison). */
  diff(items: Iterable<T>): this {
    const other = new Set(items)
    return this.filter((item) => !other.has(item))
  }

  /** diff() with a comparator that returns 0 for equal items. */
  diffUsing(items: Iterable<T>, callback: (a: T, b: T) => number): this {
    const other = [...items]
    return this.filter((item) => !other.some((candidate) => callback(item, candidate) === 0))
  }

  /** The items that are also in the given items (strict comparison). */
  intersect(items: Iterable<T>): this {
    const other = new Set(items)
    return this.filter((item) => other.has(item))
  }

  intersectUsing(items: Iterable<T>, callback: (a: T, b: T) => number): this {
    const other = [...items]
    return this.filter((item) => other.some((candidate) => callback(item, candidate) === 0))
  }

  // ---------------------------------------------------------------- ordering and slicing

  /** Sorted with the default ascending order (numbers, dates, then strings), or by a comparator. */
  sort(callback?: (a: T, b: T) => number): this {
    return this.newInstance([...this.items].sort(callback ?? ((a, b) => ascending(a, b))))
  }

  sortDesc(): this {
    return this.newInstance([...this.items].sort((a, b) => ascending(b, a)))
  }

  /**
   * Stable sort by a key or a callback value, nulls last both ways; or by several steps:
   * sortBy([['name', 'asc'], ['age', 'desc']]), sortBy(['name', (a, b) => b.age - a.age]).
   */
  sortBy(key: Getter<T>, direction?: 'asc' | 'desc'): this
  sortBy(steps: ReadonlyArray<SortStep<T>>): this
  sortBy(keyOrSteps: Getter<T> | ReadonlyArray<SortStep<T>>, direction: 'asc' | 'desc' = 'asc'): this {
    const steps: ReadonlyArray<SortStep<T>> = Array.isArray(keyOrSteps) ? keyOrSteps : [[keyOrSteps as Getter<T>, direction]]
    const comparators = steps.map((step): ((a: T, b: T) => number) => {
      if (typeof step === 'function' && step.length >= 2) return step as (a: T, b: T) => number
      const [key, order = 'asc'] = (Array.isArray(step) ? step : [step]) as [Getter<T>, ('asc' | 'desc')?]
      return (a, b) => compareBy(a, b, key, order)
    })
    return this.newInstance(
      this.items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
          for (const comparator of comparators) {
            const result = comparator(a.item, b.item)
            if (result) return result
          }
          return a.index - b.index
        })
        .map((x) => x.item),
    )
  }

  sortByDesc(key: Getter<T>): this {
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

  /** avg() under Laravel's other name. */
  average(key?: Getter<T>): number | undefined {
    return this.avg(key)
  }

  /** The middle number (the mean of the two middle ones for an even count), ignoring null and non-numbers. */
  median(key?: Getter<T>): number | undefined {
    const values = numbers(this.items, key).sort((a, b) => a - b)
    if (!values.length) return undefined
    const middle = Math.floor(values.length / 2)
    return values.length % 2 ? values[middle] : (values[middle - 1]! + values[middle]!) / 2
  }

  /** The most frequent values (strict comparison), in the order they first appear; undefined when empty. */
  mode(): T[] | undefined
  mode<K extends keyof T & string>(key: K): Array<T[K]> | undefined
  mode(key?: keyof T & string): unknown[] | undefined {
    if (this.isEmpty()) return undefined
    const counts = new Map<unknown, number>()
    for (const item of this.items) {
      const value = key === undefined ? item : read(item, key)
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    const highest = Math.max(...counts.values())
    return [...counts].filter(([, count]) => count === highest).map(([value]) => value)
  }

  /** The share of items that pass the callback, as a percentage rounded to `precision` places; undefined when empty. */
  percentage(callback: Predicate<T>, precision = 2): number | undefined {
    if (this.isEmpty()) return undefined
    return roundTo((this.items.filter(callback).length / this.items.length) * 100, precision)
  }

  /** How many items have each value, key value or callback result: [1, 2, 2].countBy() → { 1: 1, 2: 2 }. */
  countBy(key?: Getter<T>): Record<string, number> {
    const counts = new Map<string, number>()
    for (const item of this.items) {
      const value = String(key === undefined ? item : read(item, key))
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    return Object.fromEntries(counts)
  }

  /** Groups the callback's [key, value] pairs: values under the same key are collected in arrays. */
  mapToDictionary<V>(callback: (item: T, index: number) => readonly [PropertyKey, V]): Record<string, V[]> {
    const dictionary = new Map<string, V[]>()
    this.items.forEach((item, index) => {
      const [key, value] = callback(item, index)
      const name = String(key)
      const values = dictionary.get(name) ?? []
      values.push(value)
      dictionary.set(name, values)
    })
    return Object.fromEntries(dictionary)
  }

  /** mapToDictionary() with each group as a collection. */
  mapToGroups<V>(callback: (item: T, index: number) => readonly [PropertyKey, V]): Record<string, Collection<V>> {
    return Object.fromEntries(Object.entries(this.mapToDictionary(callback)).map(([key, values]) => [key, new Collection(values)]))
  }

  /** A new instance of the class for each item: new cls(item, index). */
  mapInto<C>(cls: new (item: T, index: number) => C): Collection<C> {
    return this.map((item, index) => new cls(item, index))
  }

  /** Maps nested arrays (or collections) with their items as the arguments, then the index. */
  mapSpread<U, C extends Collection<unknown>>(this: C, callback: (...args: SpreadArgs<ItemOf<C>>) => U): Collection<U> {
    return this.map((chunk, index) => callback(...([...(chunk instanceof Collection ? chunk.all() : (chunk as unknown[])), index] as SpreadArgs<ItemOf<C>>)))
  }

  /** each() with the nested items as the arguments, then the index. Return false to stop. */
  eachSpread<C extends Collection<unknown>>(this: C, callback: (...args: SpreadArgs<ItemOf<C>>) => unknown): C {
    return this.each((chunk, index) => callback(...([...(chunk instanceof Collection ? chunk.all() : (chunk as unknown[])), index] as SpreadArgs<ItemOf<C>>)))
  }

  /** reduce() with several carried values: the reducer gets them, then the item and index, and returns them as an array. */
  reduceSpread<A extends unknown[]>(callback: (...args: [...A, T, number]) => [...NoInfer<A>], ...initial: A): A {
    let result = initial
    this.items.forEach((item, index) => {
      result = callback(...result, item, index) as A
      if (!Array.isArray(result)) {
        throw new TypeError(`${this.constructor.name}::reduceSpread expects reducer to return an array, but got a '${typeNameOf(result)}' instead.`)
      }
    })
    return result
  }

  /** The first item of each value (strict comparison), or of each key or callback value. */
  unique(key?: Getter<T>): this {
    const seen = new Set<unknown>()
    return this.filter((item) => {
      const v = key === undefined ? item : read(item, key)
      if (seen.has(v)) return false
      seen.add(v)
      return true
    })
  }

  /** unique() under Laravel's strict name (unique() already compares strictly). */
  uniqueStrict(key?: Getter<T>): this {
    return this.unique(key)
  }

  chunk(size: number): Collection<this> {
    if (size <= 0) return new Collection()
    const chunks: this[] = []
    for (let i = 0; i < this.items.length; i += size) chunks.push(this.newInstance(this.items.slice(i, i + size)))
    return new Collection(chunks)
  }

  /** Negative count takes from the end. */
  take(count: number): this {
    return this.newInstance(count < 0 ? this.items.slice(count) : this.items.slice(0, count))
  }
  skip(count: number): this { return this.newInstance(this.items.slice(count)) }
  /** PHP's array_slice(): a negative offset counts from the end; a negative length leaves that many off the end. */
  slice(offset: number, length?: number): this {
    const size = this.items.length
    const start = offset < 0 ? Math.max(0, size + offset) : Math.min(offset, size)
    const end = length === undefined ? size : length < 0 ? size + length : start + length
    return this.newInstance(this.items.slice(start, Math.max(start, end)))
  }
  values(): this { return this.newInstance(this.items) }

  /** Mutates, like Laravel. */
  push(...values: T[]): this {
    this.items.push(...values)
    return this
  }

  concat(values: Iterable<T>): this {
    return this.newInstance([...this.items, ...values])
  }

  partition(callback: (item: T, index: number) => unknown): [this, this] {
    return [this.filter(callback), this.reject(callback)]
  }

  reverse(): this {
    return this.newInstance([...this.items].reverse())
  }

  shuffle(): this {
    const items = [...this.items]
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[items[i], items[j]] = [items[j]!, items[i]!]
    }
    return this.newInstance(items)
  }

  /** One random item, or `count` of them (a number or a function of the collection) in their original order. */
  random(): T
  random(count: number | ((collection: this) => number)): this
  random(count?: number | ((collection: this) => number)): T | this {
    const requested = typeof count === 'function' ? count(this) : count
    const wanted = requested ?? 1
    if (wanted > this.items.length) {
      throw new RangeError(`You requested ${wanted} items, but there are only ${this.items.length} items available.`)
    }
    if (requested === undefined) return this.items[Math.floor(Math.random() * this.items.length)]!
    const indexes = [...this.items.keys()]
    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[indexes[i], indexes[j]] = [indexes[j]!, indexes[i]!]
    }
    return this.newInstance(indexes.slice(0, Math.max(0, wanted)).sort((a, b) => a - b).map((index) => this.items[index]!))
  }

  /** Every step-th item, starting at offset. */
  nth(step: number, offset = 0): this {
    return this.newInstance(this.items.slice(offset).filter((_, position) => position % step === 0))
  }

  /** Pads to `size` items with the value; a negative size pads at the start (PHP's array_pad()). */
  pad<V>(size: number, value: V): Collection<T | V> {
    const missing = Math.abs(size) - this.items.length
    if (missing <= 0) return new Collection<T | V>(this.items)
    const padding = Array.from({ length: missing }, () => value)
    return new Collection<T | V>(size < 0 ? [...padding, ...this.items] : [...this.items, ...padding])
  }

  /** The items of one page: forPage(2, 15). */
  forPage(page: number, perPage: number): this {
    return this.slice(Math.max(0, (page - 1) * perPage), perPage)
  }

  /** `count` groups of nearly equal size, the first ones larger. */
  split(count: number): Collection<this> {
    const groups: this[] = []
    if (this.isEmpty()) return new Collection(groups)
    const size = Math.floor(this.items.length / count)
    const remain = this.items.length % count
    let start = 0
    for (let i = 0; i < count; i++) {
      const length = size + (i < remain ? 1 : 0)
      if (!length) continue
      groups.push(this.newInstance(this.items.slice(start, start + length)))
      start += length
    }
    return new Collection(groups)
  }

  /** `count` groups, every group full except the last. */
  splitIn(count: number): Collection<this> {
    return this.chunk(Math.ceil(this.items.length / count))
  }

  /** Overlapping windows of `size` items, `step` apart: [1, 2, 3].sliding(2) → [[1, 2], [2, 3]]. */
  sliding(size = 2, step = 1): Collection<this> {
    const windows = Math.floor((this.items.length - size) / step) + 1
    return Collection.times(windows, (number) => this.slice((number - 1) * step, size))
  }

  /** Chunks that grow while the callback (value, index, the current chunk) returns true. */
  chunkWhile(callback: (value: T, index: number, chunk: this) => unknown): Collection<this> {
    const chunks: this[] = []
    let chunk = this.newInstance()
    this.items.forEach((item, index) => {
      if (index > 0 && !callback(item, index, chunk)) {
        chunks.push(chunk)
        chunk = this.newInstance()
      }
      chunk.push(item)
    })
    if (chunk.isNotEmpty()) chunks.push(chunk)
    return new Collection(chunks)
  }

  /** The items before the first one that is the value (strictly) or passes the callback. */
  takeUntil(callback: Predicate<T>): this
  takeUntil(value: T): this
  takeUntil(value: unknown): this {
    const stop = this.items.findIndex(predicateFor<T>(value))
    return this.newInstance(stop === -1 ? this.items : this.items.slice(0, stop))
  }

  /** The items up to the first one that isn't the value or fails the callback. */
  takeWhile(callback: Predicate<T>): this
  takeWhile(value: T): this
  takeWhile(value: unknown): this {
    const keep = predicateFor<T>(value)
    const stop = this.items.findIndex((item, index) => !keep(item, index))
    return this.newInstance(stop === -1 ? this.items : this.items.slice(0, stop))
  }

  /** The items from the first one that is the value or passes the callback. */
  skipUntil(callback: Predicate<T>): this
  skipUntil(value: T): this
  skipUntil(value: unknown): this {
    const start = this.items.findIndex(predicateFor<T>(value))
    return this.newInstance(start === -1 ? [] : this.items.slice(start))
  }

  /** The items from the first one that isn't the value or fails the callback. */
  skipWhile(callback: Predicate<T>): this
  skipWhile(value: T): this
  skipWhile(value: unknown): this {
    const skip = predicateFor<T>(value)
    const start = this.items.findIndex((item, index) => !skip(item, index))
    return this.newInstance(start === -1 ? [] : this.items.slice(start))
  }

  /** The items at the given indexes, in collection order. */
  only(...indexes: Array<number | readonly number[]>): this {
    const wanted = new Set(indexes.flat())
    return this.newInstance(this.items.filter((_, index) => wanted.has(index)))
  }

  /** The items except those at the given indexes. */
  except(...indexes: Array<number | readonly number[]>): this {
    const unwanted = new Set(indexes.flat())
    return this.newInstance(this.items.filter((_, index) => !unwanted.has(index)))
  }

  /** The indexes: 0, 1, 2, … */
  keys(): Collection<number> {
    return new Collection(this.items.keys())
  }

  // ---------------------------------------------------------------- changing the collection in place

  /** Removes and returns the last item; with a count, a collection of the last `count` items, last first. */
  pop(): T | undefined
  pop(count: number): this
  pop(count?: number): T | undefined | this {
    if (count === undefined) return this.items.pop()
    const removed: T[] = []
    while (removed.length < count && this.items.length) removed.push(this.items.pop()!)
    return this.newInstance(removed)
  }

  /** Removes and returns the first item; with a count, a collection of the first `count` items. */
  shift(): T | undefined
  shift(count: number): this
  shift(count?: number): T | undefined | this {
    if (count !== undefined && count < 0) throw new RangeError('Number of shifted items may not be less than zero.')
    if (count === undefined) return this.items.shift()
    return this.newInstance(this.items.splice(0, count))
  }

  /** Adds an item at the start (mutates). */
  prepend(value: T): this {
    this.items.unshift(value)
    return this
  }

  /** Adds items at the start, in the given order (mutates). */
  unshift(...values: T[]): this {
    this.items.unshift(...values)
    return this
  }

  /** Adds one item at the end (mutates). */
  add(item: T): this {
    this.items.push(item)
    return this
  }

  /** Sets the item at an index (mutates); an index at or past the end appends. */
  put(index: number, value: T): this {
    if (!Number.isInteger(index) || index < 0) throw new RangeError(`Invalid collection index [${index}].`)
    if (index < this.items.length) this.items[index] = value
    else this.items.push(value)
    return this
  }

  /** Removes and returns the item at an index (mutates), or the default. */
  pull(index: number): T | undefined
  pull<D>(index: number, defaultValue: D | (() => D)): T | D
  pull<D>(index: number, defaultValue?: D | (() => D)): T | D | undefined {
    if (isIndex(index, this.items.length)) return this.items.splice(index, 1)[0]
    return typeof defaultValue === 'function' ? (defaultValue as () => D)() : defaultValue
  }

  /** Removes the items at the given indexes (mutates); the later items move up. */
  forget(...indexes: Array<number | readonly number[]>): this {
    const remove = [...new Set(indexes.flat())].filter((index) => isIndex(index, this.items.length)).sort((a, b) => b - a)
    for (const index of remove) this.items.splice(index, 1)
    return this
  }

  /**
   * Removes `length` items from `offset` (mutates), inserting the replacement there, and returns the removed items
   * (PHP's array_splice(): a negative offset counts from the end; a negative length leaves that many at the end).
   */
  splice(offset: number, length?: number, replacement: Iterable<T> = []): this {
    const size = this.items.length
    const start = offset < 0 ? Math.max(0, size + offset) : Math.min(offset, size)
    const count = length === undefined ? size - start : length < 0 ? Math.max(0, size + length - start) : length
    return this.newInstance(this.items.splice(start, count, ...replacement))
  }

  /** Replaces every item with the callback's result (mutates) and returns this collection, typed with the new items. */
  transform<U>(callback: (item: T, index: number) => U): Collection<U> {
    const items = this.items as unknown[]
    items.forEach((item, index) => {
      items[index] = callback(item as T, index)
    })
    return this as unknown as Collection<U>
  }

  /**
   * A copy with items replaced by index: an array from index 0, or { index: value }; past the end appends, and a
   * negative or fractional index throws a RangeError, as put() does.
   */
  replace(items: Iterable<T> | Readonly<Record<number, T>>): this {
    const copy = this.newInstance(this.items)
    const entries = Symbol.iterator in items
      ? [...(items as Iterable<T>)].map((value, index) => [index, value] as const)
      : Object.entries(items as Record<string, T>).map(([index, value]) => [Number(index), value] as const)
    for (const [index, value] of [...entries].sort((a, b) => a[0] - b[0])) copy.put(index, value)
    return copy
  }

  // ---------------------------------------------------------------- building collections

  /** One level of nested arrays and collections, merged (other items are dropped). */
  collapse<U>(this: Collection<readonly U[] | Collection<U>>): Collection<U> {
    const result: U[] = []
    for (const item of this.items) {
      if (item instanceof Collection) result.push(...item.all())
      else if (Array.isArray(item)) result.push(...(item as readonly U[]))
    }
    return new Collection(result)
  }

  /** Nested arrays and collections opened up (all levels, or `depth`); plain objects are kept whole. */
  flatten<C extends Collection<unknown>>(this: C): Collection<Flat<ItemOf<C>>>
  flatten<C extends Collection<unknown>>(this: C, depth: 1): Collection<Flat1<ItemOf<C>>>
  flatten(depth: number): Collection<unknown>
  flatten(depth = Infinity): Collection<unknown> {
    return new Collection(flattenItems(this.items, depth))
  }

  /** Every combination of the items with the lists' items: [1, 2] × ['a'] → [[1, 'a'], [2, 'a']]. */
  crossJoin<L extends readonly Iterable<unknown>[]>(...lists: L): Collection<[T, ...ItemsOf<L>]> {
    let rows: unknown[][] = this.items.map((item) => [item])
    for (const list of lists) {
      const values = [...list]
      rows = rows.flatMap((row) => values.map((value) => [...row, value]))
    }
    return new Collection(rows as [T, ...ItemsOf<L>][])
  }

  /** Pairs items by index with the lists' items, as collections; the shorter lists give undefined. */
  zip<U>(...lists: Array<Iterable<U>>): Collection<Collection<T | U | undefined>> {
    const arrays = lists.map((list) => [...list])
    const length = Math.max(this.items.length, ...arrays.map((array) => array.length))
    return Collection.times(length, (number) => new Collection<T | U | undefined>([this.items[number - 1], ...arrays.map((array) => array[number - 1])]))
  }

  /** The items as keys for the values: ['name', 'age'].combine(['George', 29]) → { name: 'George', age: 29 }. */
  combine<V>(values: Iterable<V>): Record<string, V> {
    const list = [...values]
    if (list.length !== this.items.length) {
      throw new RangeError('combine(): the keys and the values must have the same number of items.')
    }
    return Object.fromEntries(this.items.map((key, index) => [String(key), list[index]!]))
  }

  /** Each item as a key for its index: ['a', 'b'] → { a: 0, b: 1 }. */
  flip(): Record<string, number> {
    return Object.fromEntries(this.items.map((item, index) => [String(item), index]))
  }

  /** The items followed by the given ones (a list merges by appending). */
  merge(items: Iterable<T>): this {
    return this.concat(items)
  }

  /** The items repeated `multiplier` times. */
  multiply(multiplier: number): this {
    return this.newInstance(Array.from({ length: Math.max(0, multiplier) }, () => this.items).flat())
  }

  /**
   * Each item reduced to the given keys it has: select(['name', 'role']). An item has a key when `key in item` or
   * reading it gives a value, so a model's attributes, which its proxy serves on read, are kept.
   */
  select<K extends keyof T & string>(...keys: Array<K | readonly K[]>): Collection<Pick<T, K>> {
    const names = keys.flat() as K[]
    return this.map((item) => {
      const picked: Partial<Pick<T, K>> = {}
      if (typeof item !== 'object' || item === null) return picked as Pick<T, K>
      for (const key of names) {
        const value = item[key]
        if (key in item || value !== undefined) picked[key] = value
      }
      return picked as Pick<T, K>
    })
  }

  /** A LazyCollection over a copy of the items: later changes to this collection don't reach it. */
  lazy(): LazyCollection<T> {
    const items = this.all()
    return LazyCollection.make(() => items)
  }

  /** A base collection with the same items. */
  collect(): Collection<T> {
    return new Collection(this.items)
  }

  implode(glue: string): string
  implode(key: keyof T & string, glue: string): string
  implode(callback: (item: T, index: number) => unknown, glue: string): string
  implode(keyOrGlue: string | ((item: T, index: number) => unknown), glue?: string): string {
    if (typeof keyOrGlue === 'function') return this.items.map(keyOrGlue).join(glue)
    if (glue === undefined) return this.items.join(keyOrGlue)
    return this.items.map((item) => read(item, keyOrGlue as keyof T & string)).join(glue)
  }

  /** implode() with a different glue before the last item: join(', ', ' and ') → 'a, b and c'. */
  join(glue: string, finalGlue = ''): string {
    if (finalGlue === '' || this.items.length < 2) return this.implode(glue)
    return `${this.items.slice(0, -1).join(glue)}${finalGlue}${String(this.items.at(-1))}`
  }

  /**
   * Runs the callback (collection, value) when the value is truthy, else the default; a function value is called with
   * the collection first. Returns what the callback returns, or the collection when it returns nothing.
   */
  when<V, U = this, D = this>(
    value: V | ((collection: this) => V),
    callback: (collection: this, value: V) => U,
    otherwise?: (collection: this, value: V) => D,
  ): this | Outcome<U> | Outcome<D> {
    const resolved = typeof value === 'function' ? (value as (collection: this) => V)(this) : value
    const result = resolved ? callback(this, resolved) : otherwise?.(this, resolved)
    return (result ?? this) as this | Outcome<U> | Outcome<D>
  }

  /** when() with the condition reversed. */
  unless<V, U = this, D = this>(
    value: V | ((collection: this) => V),
    callback: (collection: this, value: V) => U,
    otherwise?: (collection: this, value: V) => D,
  ): this | Outcome<U> | Outcome<D> {
    const resolved = typeof value === 'function' ? (value as (collection: this) => V)(this) : value
    const result = !resolved ? callback(this, resolved) : otherwise?.(this, resolved)
    return (result ?? this) as this | Outcome<U> | Outcome<D>
  }

  whenEmpty<U = this, D = this>(callback: (collection: this) => U, otherwise?: (collection: this) => D): this | Outcome<U> | Outcome<D> {
    return this.when(this.isEmpty(), (collection) => callback(collection), otherwise && ((collection) => otherwise(collection)))
  }

  whenNotEmpty<U = this, D = this>(callback: (collection: this) => U, otherwise?: (collection: this) => D): this | Outcome<U> | Outcome<D> {
    return this.when(this.isNotEmpty(), (collection) => callback(collection), otherwise && ((collection) => otherwise(collection)))
  }

  /** whenNotEmpty() under Laravel's other name. */
  unlessEmpty<U = this, D = this>(callback: (collection: this) => U, otherwise?: (collection: this) => D): this | Outcome<U> | Outcome<D> {
    return this.whenNotEmpty(callback, otherwise)
  }

  /** whenEmpty() under Laravel's other name. */
  unlessNotEmpty<U = this, D = this>(callback: (collection: this) => U, otherwise?: (collection: this) => D): this | Outcome<U> | Outcome<D> {
    return this.whenEmpty(callback, otherwise)
  }

  pipe<U>(callback: (collection: this) => U): U { return callback(this) }

  /** new cls(collection). */
  pipeInto<C>(cls: new (collection: this) => C): C {
    return new cls(this)
  }

  /** Passes the collection through the callbacks in order, each getting the previous result. */
  pipeThrough<A>(callbacks: readonly [(collection: this) => A]): A
  pipeThrough<A, B>(callbacks: readonly [(collection: this) => A, (value: A) => B]): B
  pipeThrough<A, B, C>(callbacks: readonly [(collection: this) => A, (value: A) => B, (value: B) => C]): C
  pipeThrough(callbacks: ReadonlyArray<(value: never) => unknown>): unknown
  pipeThrough(callbacks: ReadonlyArray<(value: never) => unknown>): unknown {
    return callbacks.reduce<unknown>((carry, callback) => (callback as (value: unknown) => unknown)(carry), this)
  }

  tap(callback: (collection: this) => void): this {
    callback(this)
    return this
  }

  /**
   * Throws a TypeError unless every item is an instance of one of the classes or of one of the type names (typeof's,
   * plus 'null' and 'array'), with Laravel's message. Returns the collection, typed with the checked items.
   */
  ensure<E extends ClassOf | TypeName>(type: E | readonly E[]): Collection<Ensured<E>> {
    const allowed = [type].flat() as Array<ClassOf | TypeName>
    this.items.forEach((item, index) => {
      const name = typeNameOf(item)
      const ok = allowed.some((entry) => (typeof entry === 'string'
        ? entry === name || (entry === 'object' && typeof item === 'object' && item !== null && !Array.isArray(item))
        : item instanceof entry))
      if (!ok) {
        const names = allowed.map((entry) => (typeof entry === 'string' ? entry : entry.name)).join(', ')
        throw new TypeError(`Collection should only include [${names}] items, but '${name}' found at position ${index}.`)
      }
    })
    return this as unknown as Collection<Ensured<E>>
  }

  /** Logs the items (and any extra values) with console.log and returns the collection. */
  dump(...values: unknown[]): this {
    console.log(this.all(), ...values)
    return this
  }

  /** JSON with four-space indentation (PHP's JSON_PRETTY_PRINT). */
  toPrettyJson(): string {
    return JSON.stringify(this, null, 4)
  }
}

export function collect<T>(items: Iterable<T> = []): Collection<T> {
  return new Collection(items)
}
