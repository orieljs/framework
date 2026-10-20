import { Arr } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { expandWildcardKeys } from '../parse'
import { displayName, looseEquals, truthy } from './dependent'
import { isNumeric, isPlainObject } from './type'

/** PHP's in_array() comparison: `==` (a number and its text are alike), or `===` when strict. */
export function alike(a: unknown, b: unknown, strict = false): boolean {
  if (strict || a === b) return a === b
  if (typeof b === 'string' || typeof b === 'boolean') return looseEquals(a, b)
  if (typeof a === 'string' || typeof a === 'boolean') return looseEquals(b, a)
  return false
}

const listed = (values: readonly string[]): Record<string, string> => ({ values: values.join(', ') })

/** How `distinct` and `in_array` compare: PHP's loose `==` (alike()), `===`, or text in any case. */
type Comparison = 'loose' | 'strict' | 'ignore_case'

/** Whether `value` matches `other` under the comparison (`value` is the field's own, as alike() reads it). */
function matches(value: unknown, other: unknown, comparison: Comparison): boolean {
  if (comparison === 'strict') return value === other
  if (comparison === 'loose') return alike(value, other)
  return (typeof other === 'string' || typeof other === 'number') && String(other).toLowerCase() === String(value).toLowerCase()
}

/**
 * The classes PHP's `==` keeps apart for a string or finite number: numbers and numeric text by value, other text as
 * written. Anything else (booleans, null, objects, NaN and ±Infinity) has no class and is counted another way.
 */
function looseClass(value: unknown): string | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? `n:${value}` : undefined
  if (typeof value === 'string') return isNumeric(value) ? `n:${Number(value)}` : `s:${value}`
  return undefined
}

const increment = <K>(counts: Map<K, number>, key: K): Map<K, number> => counts.set(key, (counts.get(key) ?? 0) + 1)

/**
 * The values of every field a pattern names (`colors.*`, `items.*.id`), counted so that how many of them a value
 * matches is answered without reading every row again, as Laravel keeps each pattern's values for the whole pass.
 */
class PatternValues {
  /** By identity (SameValueZero): strict comparison, and null, undefined and objects under loose comparison. */
  private readonly identical = new Map<unknown, number>()
  /** Strings and numbers by their lower-cased text. */
  private readonly text = new Map<string, number>()
  /** Strings and finite numbers by looseClass(). */
  private readonly classes = new Map<string, number>()
  /** Booleans by value: what a string, number, null or object equals loosely besides its own class. */
  private readonly booleans = new Map<boolean, number>()
  /** Every value but a string, by PHP truthiness: what a boolean equals loosely. */
  private readonly truthiness = new Map<boolean, number>()
  /** NaN and ±Infinity, compared one by one. */
  private readonly unclassed: unknown[] = []

  constructor(private readonly values: readonly unknown[]) {
    for (const value of values) {
      increment(this.identical, value)
      if (typeof value === 'string' || typeof value === 'number') increment(this.text, String(value).toLowerCase())
      const loose = looseClass(value)
      if (loose !== undefined) increment(this.classes, loose)
      else if (typeof value === 'number') this.unclassed.push(value)
      if (typeof value === 'boolean') increment(this.booleans, value)
      if (typeof value !== 'string') increment(this.truthiness, truthy(value))
    }
  }

  /** How many of the values `value` matches under the comparison. */
  count(value: unknown, comparison: Comparison): number {
    if (comparison === 'strict') return Number.isNaN(value) ? 0 : (this.identical.get(value) ?? 0)
    if (comparison === 'ignore_case') return this.text.get(String(value).toLowerCase()) ?? 0
    if (typeof value === 'boolean') return this.truthiness.get(value) ?? 0
    const loose = looseClass(value)
    if (loose === undefined && typeof value === 'number') return this.values.filter((other) => alike(value, other)).length
    const own = loose === undefined ? (this.identical.get(value) ?? 0) : (this.classes.get(loose) ?? 0) + this.unclassed.filter((other) => alike(value, other)).length
    return own + (this.booleans.get(truthy(value)) ?? 0)
  }

  /** The values of the fields `pattern` names in the context's data, gathered once per validation pass. */
  static of(ctx: RuleContext, pattern: string): PatternValues {
    const key = `array:values:${pattern}`
    const cached = ctx.cache?.get(key)
    if (cached instanceof PatternValues) return cached
    const fields = expandWildcardKeys(pattern, ctx.data).filter((field) => Arr.has(ctx.data, field))
    const values = new PatternValues(fields.map((field) => Arr.get<unknown>(ctx.data, field)))
    ctx.cache?.set(key, values)
    return values
  }
}

export const arrayRules: Record<string, BuiltinRule> = {
  list: { validate: (ctx) => Array.isArray(ctx.value), messageKey: () => 'list' },
  required_array_keys: {
    validate: (ctx) => isPlainObject(ctx.value) && ctx.parameters.every((key) => Object.hasOwn(ctx.value as object, key)),
    messageKey: () => 'required_array_keys',
    replacements: (ctx) => listed(ctx.parameters),
  },
  in_array_keys: {
    validate: (ctx) => isPlainObject(ctx.value) && ctx.parameters.some((key) => Object.hasOwn(ctx.value as object, key)),
    messageKey: () => 'in_array_keys',
    replacements: (ctx) => listed(ctx.parameters),
  },
  /** Every value named is an item of the array (compared as PHP's in_array() does). */
  contains: {
    validate: (ctx) => {
      const items = ctx.value
      return Array.isArray(items) && ctx.parameters.every((needle) => items.some((item) => alike(item, needle)))
    },
    messageKey: () => 'contains',
  },
  doesnt_contain: {
    validate: (ctx) => {
      const items = ctx.value
      return Array.isArray(items) && !ctx.parameters.some((needle) => items.some((item) => alike(item, needle)))
    },
    messageKey: () => 'doesnt_contain',
    replacements: (ctx) => listed(ctx.parameters),
  },
  /**
   * Laravel's validateDistinct(): no other field under the same wildcard holds this value. `distinct:strict` compares
   * with `===`; `distinct:ignore_case` compares text case-insensitively.
   */
  distinct: {
    validate: (ctx) => {
      const comparison: Comparison = ctx.parameters.includes('ignore_case') ? 'ignore_case' : ctx.parameters.includes('strict') ? 'strict' : 'loose'
      const own = Arr.has(ctx.data, ctx.attribute) && matches(ctx.value, Arr.get(ctx.data, ctx.attribute), comparison) ? 1 : 0
      return PatternValues.of(ctx, ctx.pattern ?? ctx.attribute).count(ctx.value, comparison) - own === 0
    },
    messageKey: () => 'distinct',
  },
  /** The value is one of the values of the fields the parameter names (`in_array:colors.*`). */
  in_array: {
    validate: (ctx) => PatternValues.of(ctx, ctx.parameters[0] ?? '').count(ctx.value, 'loose') > 0,
    messageKey: () => 'in_array',
    replacements: (ctx) => ({ other: displayName(ctx, ctx.parameters[0] ?? '') }),
  },
}
