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

export const typeRules: Record<string, BuiltinRule> = {
  string: { validate: (ctx) => typeof ctx.value === 'string', messageKey: () => 'string' },
  integer: {
    validate: (ctx) => typeof ctx.value !== 'object' && /^-?\d+$/.test(String(ctx.value).trim()),
    messageKey: () => 'integer',
  },
  numeric: {
    validate: (ctx) => isNumeric(ctx.value),
    messageKey: () => 'numeric',
  },
  boolean: { validate: (ctx) => BOOLEAN_VALUES.includes(ctx.value), messageKey: () => 'boolean' },
  array: { validate: (ctx) => Array.isArray(ctx.value), messageKey: () => 'array' },
}
