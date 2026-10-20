import { Arr } from '@orieljs/support'
import type { BuiltinRule } from '../parse'
import { isEmptyValue } from '../parse'
import { otherAccepted, otherDeclined } from './acceptance'
import { displayName, fieldList, otherAndValue, otherAndValues, otherFieldMatches } from './dependent'

/**
 * The prohibited family. Not implicit, as in Laravel: a missing or blank field never runs them, and so passes; an
 * explicit null runs them and passes too (null is empty).
 */
export const prohibitedRules: Record<string, BuiltinRule> = {
  prohibited: { validate: (ctx) => isEmptyValue(ctx.value), messageKey: () => 'prohibited' },
  prohibited_if: {
    validate: (ctx) => !otherFieldMatches(ctx) || isEmptyValue(ctx.value),
    messageKey: () => 'prohibited_if',
    replacements: otherAndValue,
  },
  prohibited_unless: {
    validate: (ctx) => otherFieldMatches(ctx) || isEmptyValue(ctx.value),
    messageKey: () => 'prohibited_unless',
    replacements: otherAndValues,
  },
  prohibited_if_accepted: {
    validate: (ctx) => !otherAccepted(ctx.data, ctx.parameters[0]) || isEmptyValue(ctx.value),
    messageKey: () => 'prohibited_if_accepted',
    replacements: (ctx) => ({ other: displayName(ctx, ctx.parameters[0] ?? '') }),
  },
  prohibited_if_declined: {
    validate: (ctx) => !otherDeclined(ctx.data, ctx.parameters[0]) || isEmptyValue(ctx.value),
    messageKey: () => 'prohibited_if_declined',
    replacements: (ctx) => ({ other: displayName(ctx, ctx.parameters[0] ?? '') }),
  },
  /** While this field has a value, every field named must be missing or empty. */
  prohibits: {
    validate: (ctx) => isEmptyValue(ctx.value) || ctx.parameters.every((field) => isEmptyValue(Arr.get(ctx.data, field))),
    messageKey: () => 'prohibits',
    replacements: (ctx) => ({ other: fieldList(ctx).values! }),
  },
}
