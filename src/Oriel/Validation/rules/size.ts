import { Arr } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { isUploadedFileLike } from '../parse'
import { displayName } from './dependent'
import { isNumeric } from './type'

type SizeType = 'numeric' | 'array' | 'file' | 'string'

function hasAny(ctx: RuleContext, names: string[]): boolean {
  return names.some((name) => ctx.ruleNames.includes(name))
}

/** Laravel's numericRules: the rules that make the size rules measure a number. */
const NUMERIC_RULES = ['numeric', 'integer', 'decimal']

/** A JSON object is a PHP associative array, so it's counted like one. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * What a size rule measures and which message family it reports, decided in one place so the check and the
 * message always agree (Laravel's getSize + getAttributeType):
 * - numeric/integer/decimal rule: the number itself (a non-numeric value falls back to its string length, which the
 *   numeric rule rejects anyway);
 * - an array (or plain object): its item count;
 * - an uploaded file: its size in fractional kilobytes;
 * - a file/image rule on something that isn't a file: NaN, so every size comparison fails;
 * - anything else: the length of its string form (a number without a numeric rule counts its digits).
 */
function measure(ctx: RuleContext, value: unknown = ctx.value, numeric = hasAny(ctx, NUMERIC_RULES)): { type: SizeType; size: number } {
  if (numeric) {
    return { type: 'numeric', size: isNumeric(value) ? Number(value) : stringLength(value) }
  }
  if (Array.isArray(value)) return { type: 'array', size: value.length }
  if (isUploadedFileLike(value)) return { type: 'file', size: value.size / 1024 }
  if (hasAny(ctx, ['file', 'image'])) return { type: 'file', size: Number.NaN }
  if (isPlainObject(value)) return { type: 'array', size: Object.keys(value).length }
  if (hasAny(ctx, ['array'])) return { type: 'array', size: stringLength(value) }
  return { type: 'string', size: stringLength(value) }
}

function stringLength(value: unknown): number {
  if (value === null || value === undefined) return 0
  return [...String(value)].length
}

function sizeOf(ctx: RuleContext): number {
  return measure(ctx).size
}

type Comparison = 'gt' | 'gte' | 'lt' | 'lte'

const COMPARE: Record<Comparison, (a: number, b: number) => boolean> = {
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
}

/** PHP's gettype(), as Laravel's isSameType() compares it (a list and an object are both arrays). */
function kind(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value) || isPlainObject(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'double'
  return typeof value
}

/**
 * Laravel's validateGt() and the others: a numeric value is a number (shouldBeNumeric()); against a number literal
 * only a numeric value compares; against another field, two numbers by value, else two values of one kind by size
 * (text length, item count, kilobytes).
 */
function compareSizes(ctx: RuleContext, rule: Comparison): boolean {
  const parameter = ctx.parameters[0] ?? ''
  const other = Arr.get<unknown>(ctx.data, parameter)
  const numeric = hasAny(ctx, NUMERIC_RULES) || isNumeric(ctx.value)
  if ((other === null || other === undefined) && isNumeric(ctx.value) && isNumeric(parameter)) {
    return COMPARE[rule](Number(String(ctx.value).trim()), Number(parameter.trim()))
  }
  if (isNumeric(parameter)) return false
  if (numeric && isNumeric(ctx.value) && isNumeric(other)) return COMPARE[rule](Number(String(ctx.value).trim()), Number(String(other).trim()))
  if (kind(ctx.value) !== kind(other)) return false
  return COMPARE[rule](measure(ctx, ctx.value, numeric).size, measure(ctx, other, numeric).size)
}

/** `:value`: the other field's size, or the parameter itself (a number, or a field that isn't there). */
function comparedValue(ctx: RuleContext): Record<string, string> {
  const parameter = ctx.parameters[0] ?? ''
  const other = Arr.get<unknown>(ctx.data, parameter)
  if (other === null || other === undefined) return { value: displayName(ctx, parameter) }
  return { value: String(measure(ctx, other, hasAny(ctx, NUMERIC_RULES) || isNumeric(ctx.value)).size) }
}

const comparison = (rule: Comparison): BuiltinRule => ({
  validate: (ctx) => compareSizes(ctx, rule),
  messageKey: (ctx) => `${rule}.${measure(ctx, ctx.value, hasAny(ctx, NUMERIC_RULES) || isNumeric(ctx.value)).type}`,
  replacements: comparedValue,
})

function sizeType(ctx: RuleContext): SizeType {
  return measure(ctx).type
}

export const sizeRules: Record<string, BuiltinRule> = {
  max: {
    validate: (ctx) => sizeOf(ctx) <= Number(ctx.parameters[0]),
    messageKey: (ctx) => `max.${sizeType(ctx)}`,
    replacements: (ctx) => ({ max: ctx.parameters[0] ?? '' }),
  },
  min: {
    validate: (ctx) => sizeOf(ctx) >= Number(ctx.parameters[0]),
    messageKey: (ctx) => `min.${sizeType(ctx)}`,
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '' }),
  },
  between: {
    validate: (ctx) => {
      const size = sizeOf(ctx)
      return size >= Number(ctx.parameters[0]) && size <= Number(ctx.parameters[1])
    },
    messageKey: (ctx) => `between.${sizeType(ctx)}`,
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '', max: ctx.parameters[1] ?? '' }),
  },
  size: {
    validate: (ctx) => sizeOf(ctx) === Number(ctx.parameters[0]),
    messageKey: (ctx) => `size.${sizeType(ctx)}`,
    replacements: (ctx) => ({ size: ctx.parameters[0] ?? '' }),
  },
  gt: comparison('gt'),
  gte: comparison('gte'),
  lt: comparison('lt'),
  lte: comparison('lte'),
  in: { validate: (ctx) => isListed(ctx.value, ctx.parameters, ctx.ruleNames), messageKey: () => 'in' },
  not_in: { validate: (ctx) => !isListed(ctx.value, ctx.parameters, ctx.ruleNames), messageKey: () => 'not_in' },
}

/**
 * Laravel's validateIn(): the value's text is one of `list`. An array or an object never is, unless the field also has
 * `array`: then every item must be a listed scalar. `not_in` is its opposite, arrays included.
 */
export function isListed(value: unknown, list: readonly string[], ruleNames: readonly string[]): boolean {
  if (Array.isArray(value) && ruleNames.includes('array')) {
    return value.every((item) => (typeof item !== 'object' || item === null) && list.includes(String(item)))
  }
  return (typeof value !== 'object' || value === null) && list.includes(String(value))
}
