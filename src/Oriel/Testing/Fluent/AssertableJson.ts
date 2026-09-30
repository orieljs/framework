import { Arr } from '@orieljs/support'
import { assert, equals, fail, format } from '../assert'

type Json = unknown
type Scope<T extends AssertableJson> = (json: T) => unknown

/** 'string', 'integer', 'double', 'number', 'boolean', 'array' (a list or an object, like PHP), 'object', 'null'. */
function typeOf(value: unknown): string[] {
  if (value === null) return ['null']
  if (Array.isArray(value)) return ['array']
  switch (typeof value) {
    case 'string':
      return ['string']
    case 'boolean':
      return ['boolean']
    case 'number':
      return Number.isInteger(value) ? ['integer', 'number'] : ['double', 'float', 'number']
    case 'object':
      return ['array', 'object']
    default:
      return [typeof value]
  }
}

/**
 * Laravel's Illuminate\Testing\Fluent\AssertableJson: fluent, scoped assertions over decoded JSON. Inside a scope
 * (has(key, callback), first(), each()) every property must be interacted with, or etc() must be called.
 */
export class AssertableJson {
  protected interactedKeys: string[] = []

  constructor(
    protected readonly props: Json,
    protected readonly path: string | undefined = undefined,
  ) {}

  static fromJson(json: Json): AssertableJson {
    return new AssertableJson(json)
  }

  /** A child scope of the same class (subclasses override to keep their extra state out of scopes). */
  protected newScope(props: Json, path: string): AssertableJson {
    return new AssertableJson(props, path)
  }

  protected dotPath(key = ''): string {
    if (this.path === undefined) return key
    return key === '' ? this.path : `${this.path}.${key}`
  }

  /** The value at `key` in this scope, or the whole scope. */
  protected prop(key?: string): Json {
    if (key !== undefined && this.hasOwnKey(key)) return (this.props as Record<string, unknown>)[key]
    return Arr.get(this.props, key)
  }

  /** A literal key of this scope wins over a dot path, like Laravel's Arr::get (keys such as 'items.0.name'). */
  private hasOwnKey(key: string): boolean {
    return typeof this.props === 'object' && this.props !== null && Object.hasOwn(this.props, key)
  }

  private exists(key: string): boolean {
    return this.hasOwnKey(key) || Arr.has(this.props, key)
  }

  protected interactsWith(key: string | number): void {
    const prop = this.hasOwnKey(String(key)) ? String(key) : String(key).split('.')[0]!
    if (!this.interactedKeys.includes(prop)) this.interactedKeys.push(prop)
  }

  /** Every property of the scope was checked (called when a scope ends). */
  interacted(): void {
    const props = this.prop()
    const keys = typeof props === 'object' && props !== null ? Object.keys(props) : []
    const unexpected = keys.filter((key) => !this.interactedKeys.includes(key))
    assert(
      unexpected.length === 0,
      this.path === undefined ? 'Unexpected properties were found on the root level.' : `Unexpected properties were found in scope [${this.path}].`,
      { actual: unexpected, expected: [] },
    )
  }

  /** Allow the properties this scope didn't check. */
  etc(): this {
    const props = this.prop()
    this.interactedKeys = typeof props === 'object' && props !== null ? Object.keys(props) : []
    return this
  }

  // Has ------------------------------------------------------------------------------------------------------

  /** has('key'), has('key', 3), has('key', json => …), has('key', 3, first => …), or has(3) for the root size. */
  has(key: string | number, length?: number | Scope<this>, callback?: Scope<this>): this {
    if (typeof key === 'number' && length === undefined) return this.count(key)
    const name = String(key)
    assert(this.exists(name), `Property [${this.dotPath(name)}] does not exist.`)
    this.interactsWith(name)
    if (callback !== undefined) {
      return this.has(name, (scope: this) => {
        if (typeof length === 'number') scope.count(length)
        scope.first(callback).etc()
      })
    }
    if (typeof length === 'function') return this.scope(name, length)
    if (typeof length === 'number') return this.count(name, length)
    return this
  }

  /** hasAll(['a', 'b']) or hasAll({ items: 3 }). */
  hasAll(keys: string | string[] | Record<string, number>): this {
    if (typeof keys === 'string' || Array.isArray(keys)) {
      for (const key of [keys].flat()) this.has(key)
      return this
    }
    for (const [key, length] of Object.entries(keys)) this.has(key, length)
    return this
  }

  hasAny(keys: string | string[]): this {
    const list = [keys].flat()
    const present = list.filter((key) => this.exists(key))
    assert(present.length > 0, `None of properties [${list.map((key) => this.dotPath(key)).join(', ')}] exist.`)
    for (const key of present) this.interactsWith(key)
    return this
  }

  missing(key: string): this {
    assert(!this.exists(key), `Property [${this.dotPath(key)}] was found while it was expected to be missing.`)
    return this
  }

  missingAll(keys: string | string[]): this {
    for (const key of [keys].flat()) this.missing(key)
    return this
  }

  /** count(3) checks this scope's size; count('items', 3) a property's. */
  count(key: string | number, length?: number): this {
    if (typeof key === 'number') {
      const size = sizeOf(this.prop())
      assert(size === key, this.path === undefined ? 'Root level does not have the expected size.' : `Property [${this.path}] does not have the expected size.`, { actual: size, expected: key })
      return this
    }
    this.has(key)
    const size = sizeOf(this.prop(key))
    assert(size === length, `Property [${this.dotPath(key)}] does not have the expected size.`, { actual: size, expected: length })
    return this
  }

  countBetween(key: string, min: number, max: number): this {
    this.has(key)
    const size = sizeOf(this.prop(key))
    assert(size >= min && size <= max, `Property [${this.dotPath(key)}] size is not between ${min} and ${max}.`, { actual: size })
    return this
  }

  // Matching -------------------------------------------------------------------------------------------------

  /** where('name', 'Ann'), or where('name', value => value.startsWith('A')). Objects compare ignoring key order. */
  where(key: string, expected: unknown): this {
    this.has(key)
    const actual = this.prop(key)
    if (typeof expected === 'function') {
      assert((expected as (value: unknown) => unknown)(actual), `Property [${this.dotPath(key)}] was marked as invalid using a closure.`)
      return this
    }
    const normalized = toPlain(expected)
    assert(equals(normalized, actual), `Property [${this.dotPath(key)}] does not match the expected value.`, { actual, expected: normalized })
    return this
  }

  whereNot(key: string, expected: unknown): this {
    this.has(key)
    const actual = this.prop(key)
    if (typeof expected === 'function') {
      assert(!(expected as (value: unknown) => unknown)(actual), `Property [${this.dotPath(key)}] was marked as invalid using a closure.`)
      return this
    }
    assert(!equals(toPlain(expected), actual), `Property [${this.dotPath(key)}] contains a value that should be missing: [${key}, ${format(expected)}]`)
    return this
  }

  whereNull(key: string): this {
    this.has(key)
    const actual = this.prop(key)
    assert(actual === null, `Property [${this.dotPath(key)}] should be null.`, { actual, expected: null })
    return this
  }

  whereNotNull(key: string): this {
    this.has(key)
    assert(this.prop(key) !== null, `Property [${this.dotPath(key)}] should not be null.`)
    return this
  }

  whereAll(bindings: Record<string, unknown>): this {
    for (const [key, value] of Object.entries(bindings)) this.where(key, value)
    return this
  }

  /** whereType('id', 'integer'), whereType('name', 'string|null'), whereType('tags', ['array', 'null']). */
  whereType(key: string, expected: string | string[]): this {
    this.has(key)
    const types = typeof expected === 'string' ? expected.split('|') : expected
    const actual = typeOf(this.prop(key))
    assert(
      types.some((type) => actual.includes(type)),
      `Property [${this.dotPath(key)}] is not of expected type [${types.join('|')}].`,
      { actual: actual[0], expected: types.join('|') },
    )
    return this
  }

  whereAllType(bindings: Record<string, string | string[]>): this {
    for (const [key, type] of Object.entries(bindings)) this.whereType(key, type)
    return this
  }

  /** The list contains every expected value (or one passing the callback); a string contains the substring. */
  whereContains(key: string, expected: unknown): this {
    this.has(key)
    const actual = this.prop(key)
    if (typeof actual === 'string') {
      assert(actual.includes(String(expected)), `Property [${this.dotPath(key)}] does not contain [${format(expected)}].`)
      return this
    }
    const values = typeof actual === 'object' && actual !== null ? Object.values(actual) : [actual]
    const wanted = Array.isArray(expected) ? expected : [expected]
    const missing = wanted.filter((item) =>
      typeof item === 'function' ? !values.some((value) => (item as (value: unknown) => unknown)(value)) : !values.some((value) => equals(toPlain(item), value)),
    )
    assert(missing.length === 0, `Property [${this.dotPath(key)}] does not contain [${missing.map(format).join(', ')}].`, { actual })
    return this
  }

  // Scoping --------------------------------------------------------------------------------------------------

  protected scope(key: string, callback: Scope<this>): this {
    const props = this.prop(key)
    const path = this.dotPath(key)
    assert(typeof props === 'object' && props !== null, `Property [${path}] is not scopeable.`)
    const scope = this.newScope(props, path) as this
    callback(scope)
    scope.interacted()
    return this
  }

  first(callback: Scope<this>): this {
    const props = this.prop()
    const keys = typeof props === 'object' && props !== null ? Object.keys(props) : []
    if (keys.length === 0) {
      fail(this.path === undefined ? 'Cannot scope directly onto the first element of the root level because it is empty.' : `Cannot scope directly onto the first element of property [${this.path}] because it is empty.`)
    }
    this.interactsWith(keys[0]!)
    return this.scope(keys[0]!, callback)
  }

  each(callback: Scope<this>): this {
    const props = this.prop()
    const keys = typeof props === 'object' && props !== null ? Object.keys(props) : []
    if (keys.length === 0) {
      fail(this.path === undefined ? 'Cannot scope directly onto each element of the root level because it is empty.' : `Cannot scope directly onto each element of property [${this.path}] because it is empty.`)
    }
    for (const key of keys) {
      this.interactsWith(key)
      this.scope(key, callback)
    }
    return this
  }

  // Helpers --------------------------------------------------------------------------------------------------

  when(condition: unknown, callback: (json: this) => unknown, otherwise?: (json: this) => unknown): this {
    if (condition) callback(this)
    else otherwise?.(this)
    return this
  }

  dump(key?: string): this {
    console.log(format(this.prop(key)))
    return this
  }

  toArray(): Json {
    return this.prop()
  }
}

function sizeOf(value: unknown): number {
  if (Array.isArray(value)) return value.length
  if (typeof value === 'object' && value !== null) return Object.keys(value).length
  if (typeof value === 'string') return value.length
  return 0
}

/** Expected values go through JSON like the response did: models, collections and dates compare as their JSON. */
function toPlain(value: unknown): unknown {
  return value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown)
}
