import type { RuleCallback, Rules, ValidationFactory } from '@orieljs/contracts'
import type { BuiltinRule } from './parse'
import { builtinRules } from './registry'
import { RULE_FLAGS, ValidatorImpl } from './Validator'

export class ValidationFactoryImpl implements ValidationFactory {
  private readonly extended: Record<string, BuiltinRule> = {}

  make<const R extends Rules>(
    data: Record<string, unknown>,
    rules: R,
    messages: Record<string, string> = {},
    attributes: Record<string, string> = {},
  ): ValidatorImpl<R> {
    return new ValidatorImpl(data, rules, messages, attributes, { ...builtinRules, ...this.extended })
  }

  /** Every rule this factory knows, built-in and extend()ed, sorted (for editors: `oriel ide:info`). */
  ruleNames(): string[] {
    return [...new Set([...Object.keys(builtinRules), ...RULE_FLAGS, ...Object.keys(this.extended)])].sort()
  }

  extend(name: string, callback: RuleCallback, message?: string): void {
    this.extended[name] = {
      validate: (ctx) => callback(ctx.attribute, ctx.value, ctx.parameters, ctx.data),
      messageKey: () => name,
      ...(message === undefined ? {} : { message }),
      defaultMessage: message ?? 'The :attribute field is invalid.',
    }
  }
}
