import { Arr } from '@orieljs/support'
import { defaultAttributeName } from '../messages'
import type { RuleContext } from '../parse'
import { isNumeric } from './type'

/** PHP's truthiness, for a loose comparison with true or false. */
export function truthy(value: unknown): boolean {
  if (typeof value === 'string') return value !== '' && value !== '0'
  if (Array.isArray(value)) return value.length > 0
  return Boolean(value)
}

/** PHP 8's `==` between a field's value and a rule parameter (text, or true/false once converted). */
export function looseEquals(value: unknown, parameter: string | boolean): boolean {
  if (typeof parameter === 'boolean') return truthy(value) === parameter
  if (typeof value === 'number') return isNumeric(parameter) ? Number(parameter) === value : String(value) === parameter
  if (typeof value === 'string') return isNumeric(value) && isNumeric(parameter) ? Number(value) === Number(parameter) : value === parameter
  return false
}

/**
 * Laravel's parseDependentRuleParameters() and its in_array() check, for the `_if` and `_unless` rules: whether the
 * field named by the first parameter holds one of the others. `true`/`false` match a boolean (or a field with the
 * `boolean` rule, whose '1' and '0' they then match); `null` matches a null or missing field; numbers match their text.
 */
export function otherFieldMatches(ctx: RuleContext): boolean {
  const [field = '', ...listed] = ctx.parameters
  const other = Arr.get<unknown>(ctx.data, field)
  let values: Array<string | boolean | null> = listed
  if (typeof other === 'boolean' || ctx.getRule?.(field, 'boolean') !== undefined) {
    values = values.map((value) => (value === 'true' ? true : value === 'false' ? false : value))
  }
  if (other === null || other === undefined) {
    values = values.map((value) => (typeof value === 'string' && value.toLowerCase() === 'null' ? null : value))
    return values.includes(null)
  }
  if (typeof other === 'boolean') return values.includes(other)
  return values.some((value) => value !== null && looseEquals(other, value))
}

/** Laravel's getDisplayableValue(): how a message shows a value (true, false, empty, array, or its text). */
export function displayableValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (value === null || value === undefined) return 'empty'
  if (typeof value === 'object') return 'array'
  return String(value)
}

/** Laravel's getDisplayableAttribute(): the field's custom name, else its humanized key. */
export function displayName(ctx: RuleContext, field: string): string {
  return ctx.displayName?.(field) ?? defaultAttributeName(field)
}

/** `:other` and `:value` for the `_if` rules: the other field's name and the value it holds. */
export function otherAndValue(ctx: RuleContext): Record<string, string> {
  const field = ctx.parameters[0] ?? ''
  return { other: displayName(ctx, field), value: displayableValue(Arr.get(ctx.data, field)) }
}

/** `:other` and `:values` for the `_unless` rules: the other field's name and the values listed. */
export function otherAndValues(ctx: RuleContext): Record<string, string> {
  return { other: displayName(ctx, ctx.parameters[0] ?? ''), values: ctx.parameters.slice(1).join(', ') }
}

/** `:values` for the `_with` rules: the fields named, joined with " / ". */
export function fieldList(ctx: RuleContext): Record<string, string> {
  return { values: ctx.parameters.map((field) => displayName(ctx, field)).join(' / ') }
}
