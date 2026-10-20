import type { BuiltinRule } from '../parse'
import { isNumeric } from './type'

/** Laravel's `preg_match('/[^0-9]/', $value)` check: a number or text made only of digits. */
const onlyDigits = (value: unknown): boolean => (typeof value === 'string' || typeof value === 'number') && /^\d+$/.test(String(value))

/** Laravel's ensureExponentWithinAllowedRange(): a written exponent past ±1000 isn't read. */
const MAX_EXPONENT = 1000

/**
 * A decimal number's digits and its power of ten (`'1.25'` → 125n and -2; `'1e3'` → 1n and 3), for exact remainders;
 * undefined when its written exponent is past ±1000.
 */
function decimal(text: string): { digits: bigint; exponent: number } | undefined {
  const [, sign = '', whole = '', fraction = '', power = '0'] = /^\s*([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?\s*$/.exec(text) ?? []
  if (Math.abs(Number(power)) > MAX_EXPONENT) return undefined
  return { digits: BigInt(`${sign}${whole}${fraction}` || '0'), exponent: Number(power) - fraction.length }
}

/** Laravel's validateMultipleOf(), in decimals as BigDecimal is (0.3 is a multiple of 0.1); an exponent past ±1000 fails. */
function isMultipleOf(value: unknown, divisor: string): boolean {
  if (!isNumeric(value) || !isNumeric(divisor)) return false
  const a = decimal(String(value))
  const b = decimal(divisor)
  if (a === undefined || b === undefined) return false
  const exponent = Math.min(a.exponent, b.exponent)
  const numerator = a.digits * 10n ** BigInt(a.exponent - exponent)
  const denominator = b.digits * 10n ** BigInt(b.exponent - exponent)
  if (denominator === 0n) return false
  return numerator % denominator === 0n
}

/**
 * Laravel's validateDecimal(): a number with exactly `min` decimal places, or between `min` and `max`. Laravel's
 * `/^[+-]?\d*\.?(\d*)$/`, written with the dot and its digits as one optional group: the same strings and places,
 * without the two runs of digits that make a long number with an exponent backtrack quadratically.
 */
function hasDecimals(value: unknown, min: string, max: string | undefined): boolean {
  if (!isNumeric(value)) return false
  const match = /^[+-]?\d*(?:\.(\d*))?$/.exec(String(value).trim())
  if (match === null) return false
  const places = match[1] ?? ''
  return max === undefined ? places.length === Number(min) : places.length >= Number(min) && places.length <= Number(max)
}

const length = (value: unknown): number => String(value).length

export const numericRules: Record<string, BuiltinRule> = {
  decimal: {
    validate: (ctx) => hasDecimals(ctx.value, ctx.parameters[0] ?? '', ctx.parameters[1]),
    messageKey: () => 'decimal',
    replacements: (ctx) => ({ decimal: ctx.parameters[1] === undefined ? (ctx.parameters[0] ?? '') : `${ctx.parameters[0]}-${ctx.parameters[1]}` }),
  },
  digits_between: {
    validate: (ctx) => onlyDigits(ctx.value) && length(ctx.value) >= Number(ctx.parameters[0]) && length(ctx.value) <= Number(ctx.parameters[1]),
    messageKey: () => 'digits_between',
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '', max: ctx.parameters[1] ?? '' }),
  },
  max_digits: {
    validate: (ctx) => onlyDigits(ctx.value) && length(ctx.value) <= Number(ctx.parameters[0]),
    messageKey: () => 'max_digits',
    replacements: (ctx) => ({ max: ctx.parameters[0] ?? '' }),
  },
  min_digits: {
    validate: (ctx) => onlyDigits(ctx.value) && length(ctx.value) >= Number(ctx.parameters[0]),
    messageKey: () => 'min_digits',
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '' }),
  },
  multiple_of: {
    validate: (ctx) => isMultipleOf(ctx.value, ctx.parameters[0] ?? ''),
    messageKey: () => 'multiple_of',
    replacements: (ctx) => ({ value: ctx.parameters[0] ?? '' }),
  },
}
