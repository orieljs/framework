import { Arr } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { isEmptyValue } from '../parse'

function isFieldPresent(field: string, data: Record<string, unknown>): boolean {
  return Arr.has(data, field) && !isEmptyValue(Arr.get(data, field))
}

function anyPresent(fields: string[], data: Record<string, unknown>): boolean {
  return fields.some((field) => isFieldPresent(field, data))
}

function allPresent(fields: string[], data: Record<string, unknown>): boolean {
  return fields.every((field) => isFieldPresent(field, data))
}

export const presenceRules: Record<string, BuiltinRule> = {
  required: {
    implicit: true,
    validate: (ctx: RuleContext) => !isEmptyValue(ctx.value),
    messageKey: () => 'required',
  },
  required_if: {
    implicit: true,
    validate: (ctx: RuleContext) => {
      const [other, ...values] = ctx.parameters
      const applies = values.includes(String(Arr.get(ctx.data, other)))
      return !applies || !isEmptyValue(ctx.value)
    },
    messageKey: () => 'required_if',
    replacements: (ctx) => ({ other: ctx.parameters[0] ?? '', value: ctx.parameters.slice(1).join(', ') }),
  },
  required_unless: {
    implicit: true,
    validate: (ctx: RuleContext) => {
      const [other, ...values] = ctx.parameters
      const applies = !values.includes(String(Arr.get(ctx.data, other)))
      return !applies || !isEmptyValue(ctx.value)
    },
    messageKey: () => 'required_unless',
    replacements: (ctx) => ({ other: ctx.parameters[0] ?? '', values: ctx.parameters.slice(1).join(', ') }),
  },
  required_with: {
    implicit: true,
    validate: (ctx: RuleContext) => !anyPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_with',
    replacements: (ctx) => ({ values: ctx.parameters.join(' / ') }),
  },
  required_with_all: {
    implicit: true,
    validate: (ctx: RuleContext) => !allPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_with_all',
    replacements: (ctx) => ({ values: ctx.parameters.join(' / ') }),
  },
  required_without: {
    implicit: true,
    validate: (ctx: RuleContext) => ctx.parameters.every((f) => isFieldPresent(f, ctx.data)) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_without',
    replacements: (ctx) => ({ values: ctx.parameters.join(' / ') }),
  },
  required_without_all: {
    implicit: true,
    validate: (ctx: RuleContext) => anyPresent(ctx.parameters, ctx.data) || !isEmptyValue(ctx.value),
    messageKey: () => 'required_without_all',
    replacements: (ctx) => ({ values: ctx.parameters.join(' / ') }),
  },
}
