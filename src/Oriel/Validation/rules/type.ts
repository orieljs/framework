import type { BuiltinRule } from '../parse'

const BOOLEAN_VALUES: unknown[] = [true, false, 0, 1, '0', '1']

/** PHP's is_numeric for strings: optional surrounding whitespace and sign, decimal digits, optional exponent. */
const NUMERIC_STRING_RE = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/

/**
 * Laravel's `numeric` (PHP is_numeric): a finite number, or a decimal string. Unlike `Number()`, it rejects
 * "Infinity", hex/binary/octal literals ("0x1F", "0b101", "0o7") and the empty string.
 */
export function isNumeric(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  return typeof value === 'string' && NUMERIC_STRING_RE.test(value)
}

/** A JSON object: what PHP calls an associative array. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export const typeRules: Record<string, BuiltinRule> = {
  string: { validate: (ctx) => typeof ctx.value === 'string', messageKey: () => 'string' },
  /** `integer:strict` refuses the text of a number (Laravel's is_int()). */
  integer: {
    validate: (ctx) =>
      ctx.parameters[0] === 'strict'
        ? Number.isInteger(ctx.value)
        : typeof ctx.value !== 'object' && /^-?\d+$/.test(String(ctx.value).trim()),
    messageKey: () => 'integer',
  },
  /** `numeric:strict` refuses the text of a number. */
  numeric: {
    validate: (ctx) => (ctx.parameters[0] === 'strict' ? typeof ctx.value === 'number' && Number.isFinite(ctx.value) : isNumeric(ctx.value)),
    messageKey: () => 'numeric',
  },
  /** `boolean:strict` lets only true and false through. */
  boolean: {
    validate: (ctx) => (ctx.parameters[0] === 'strict' ? typeof ctx.value === 'boolean' : BOOLEAN_VALUES.includes(ctx.value)),
    messageKey: () => 'boolean',
  },
  /**
   * `array`: a list. `array:name,email`: an object (PHP's associative array) whose keys are all among those named, as
   * Laravel's validateArray() with keys.
   */
  array: {
    validate: (ctx) => (ctx.parameters.length === 0 ? Array.isArray(ctx.value) : isPlainObject(ctx.value) && Object.keys(ctx.value).every((key) => ctx.parameters.includes(key))),
    messageKey: () => 'array',
  },
}
