import { Arr } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { isEmptyValue } from '../parse'
import { otherAccepted, otherDeclined } from './acceptance'
import { displayName, displayableValue, fieldList, otherAndValue, otherAndValues, otherFieldMatches } from './dependent'

function isFieldPresent(field: string, data: Record<string, unknown>): boolean {
  return Arr.has(data, field) && !isEmptyValue(Arr.get(data, field))
}

function anyPresent(fields: string[], data: Record<string, unknown>): boolean {
  return fields.some((field) => isFieldPresent(field, data))
}

function allPresent(fields: string[], data: Record<string, unknown>): boolean {
  return fields.every((field) => isFieldPresent(field, data))
}

/** Laravel's Arr::hasAny() and Arr::has() on several keys: whether any (or every) key is there, whatever its value. */
const hasAnyKey = (fields: string[], data: Record<string, unknown>): boolean => fields.some((field) => Arr.has(data, field))
const hasEveryKey = (fields: string[], data: Record<string, unknown>): boolean => fields.length > 0 && fields.every((field) => Arr.has(data, field))

/** `:other` and `:value` for the `_unless` rules that show the first value listed (Laravel's replaceMissingUnless()). */
const otherAndFirstValue = (ctx: RuleContext): Record<string, string> => ({
  other: displayName(ctx, ctx.parameters[0] ?? ''),
  value: displayableValue(ctx.parameters[1]),
})

const otherName = (ctx: RuleContext): Record<string, string> => ({ other: displayName(ctx, ctx.parameters[0] ?? '') })

export const presenceRules: Record<string, BuiltinRule> = {
  required: {
    implicit: true,
    validate: (ctx: RuleContext) => !isEmptyValue(ctx.value),
    messageKey: () => 'required',
  },
  required_if: {
    implicit: true,
    // Laravel: nothing is required while the other field is missing.
    validate: (ctx: RuleContext) => !Arr.has(ctx.data, ctx.parameters[0] ?? '') || !otherFieldMatches(ctx) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_if',
    replacements: otherAndValue,
  },
  required_unless: {
    implicit: true,
    validate: (ctx: RuleContext) => otherFieldMatches(ctx) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_unless',
    replacements: otherAndValues,
  },
  required_with: {
    implicit: true,
    validate: (ctx: RuleContext) => !anyPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_with',
    replacements: fieldList,
  },
  required_with_all: {
    implicit: true,
    validate: (ctx: RuleContext) => !allPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_with_all',
    replacements: fieldList,
  },
  required_without: {
    implicit: true,
    validate: (ctx: RuleContext) => ctx.parameters.every((f) => isFieldPresent(f, ctx.data)) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_without',
    replacements: fieldList,
  },
  required_without_all: {
    implicit: true,
    validate: (ctx: RuleContext) => anyPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_without_all',
    replacements: fieldList,
  },
  required_if_accepted: {
    implicit: true,
    validate: (ctx) => !otherAccepted(ctx.data, ctx.parameters[0]) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_if_accepted',
    replacements: otherName,
  },
  required_if_declined: {
    implicit: true,
    validate: (ctx) => !otherDeclined(ctx.data, ctx.parameters[0]) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_if_declined',
    replacements: otherName,
  },

  /** The key is there, whatever its value (null and '' included). */
  present: { implicit: true, validate: (ctx) => Arr.has(ctx.data, ctx.attribute), messageKey: () => 'present' },
  present_if: {
    implicit: true,
    validate: (ctx) => !otherFieldMatches(ctx) || Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'present_if',
    replacements: otherAndValue,
  },
  present_unless: {
    implicit: true,
    validate: (ctx) => otherFieldMatches(ctx) || Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'present_unless',
    replacements: otherAndFirstValue,
  },
  present_with: {
    implicit: true,
    validate: (ctx) => !hasAnyKey(ctx.parameters, ctx.data) || Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'present_with',
    replacements: fieldList,
  },
  present_with_all: {
    implicit: true,
    validate: (ctx) => !hasEveryKey(ctx.parameters, ctx.data) || Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'present_with_all',
    replacements: fieldList,
  },

  /** A key that is there must not be empty; a missing key passes. */
  filled: { implicit: true, validate: (ctx) => !Arr.has(ctx.data, ctx.attribute) || !isEmptyValue(ctx.value), messageKey: () => 'filled' },

  /** The key is not there at all (null counts as there). */
  missing: { implicit: true, validate: (ctx) => !Arr.has(ctx.data, ctx.attribute), messageKey: () => 'missing' },
  missing_if: {
    implicit: true,
    validate: (ctx) => !otherFieldMatches(ctx) || !Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'missing_if',
    replacements: otherAndValue,
  },
  missing_unless: {
    implicit: true,
    validate: (ctx) => otherFieldMatches(ctx) || !Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'missing_unless',
    replacements: otherAndFirstValue,
  },
  missing_with: {
    implicit: true,
    validate: (ctx) => !hasAnyKey(ctx.parameters, ctx.data) || !Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'missing_with',
    replacements: fieldList,
  },
  missing_with_all: {
    implicit: true,
    validate: (ctx) => !hasEveryKey(ctx.parameters, ctx.data) || !Arr.has(ctx.data, ctx.attribute),
    messageKey: () => 'missing_with_all',
    replacements: fieldList,
  },
}
