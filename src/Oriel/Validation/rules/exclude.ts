import { Arr } from '@orieljs/support'
import type { BuiltinRule } from '../parse'
import { isEmptyValue } from '../parse'
import { otherFieldMatches } from './dependent'

/** Laravel's exclude rules: validate() returning false takes the field out (BuiltinRule.excludes). */
export const excludeRules: Record<string, BuiltinRule> = {
  exclude: { excludes: true, validate: () => false, messageKey: () => 'exclude' },
  /** Excluded when the other field holds one of the values; nothing happens while the other field is missing. */
  exclude_if: {
    excludes: true,
    validate: (ctx) => !Arr.has(ctx.data, ctx.parameters[0] ?? '') || !otherFieldMatches(ctx),
    messageKey: () => 'exclude_if',
  },
  exclude_unless: { excludes: true, validate: (ctx) => otherFieldMatches(ctx), messageKey: () => 'exclude_unless' },
  /** Excluded while the other field's key is there. */
  exclude_with: { excludes: true, validate: (ctx) => !Arr.has(ctx.data, ctx.parameters[0] ?? ''), messageKey: () => 'exclude_with' },
  /** Excluded while any field named is missing or empty. */
  exclude_without: {
    excludes: true,
    validate: (ctx) => !ctx.parameters.some((field) => isEmptyValue(Arr.get(ctx.data, field))),
    messageKey: () => 'exclude_without',
  },
}
