import type { NumericValue, RuleTyping } from '@orieljs/contracts'
import { BuiltinRuleObject, type InferRuleType, type InferValidatedType, PasswordRule, Rule } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

test('Rule.in() lets its values through, and a listed number its text', () => {
  const _rules = { status: ['required', Rule.in(['draft', 'publish'])], page: [Rule.in([1, 2])] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ status: 'draft' | 'publish'; page?: 1 | 2 | '1' | '2' }>()
})

test('with array on the field, in and Rule.in() type each item', () => {
  expectTypeOf<InferRuleType<'array|in:draft,publish'>>().toEqualTypeOf<Array<'draft' | 'publish'>>()
  const _rules = { tags: ['required', 'array', Rule.in(['a', 'b'])] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ tags: Array<'a' | 'b'> }>()
})

test('Rule.in() with a list known only as strings says nothing, as the number 1 passes for "1"', () => {
  const ids: string[] = ['1', '2']
  const _rules = { page: ['required', Rule.in(ids)], tags: ['array', Rule.in(ids)] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ page: unknown; tags?: unknown[] }>()
})

test('the password rule is a string; unique and exists change nothing', () => {
  const _rules = {
    password: ['required', Rule.password(), 'confirmed'],
    current: [PasswordRule.min(12).mixedCase()],
    email: ['required', 'email', Rule.unique('users').ignore(1)],
    team: ['required', Rule.exists('teams', 'id')],
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ password: string; current?: string; email: string; team: unknown }>()
})

test('a BuiltinRuleObject subclass sets its typing with its type argument', () => {
  class EvenRule extends BuiltinRuleObject<{ value: NumericValue }> {
    readonly ruleName = 'even'
    passes(_attribute: string, value: unknown): boolean {
      return Number(value) % 2 === 0
    }
  }
  const _rules = { count: ['required', new EvenRule()] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ count: NumericValue }>()
  expectTypeOf<EvenRule['__typing']>().toEqualTypeOf<{ value: NumericValue } | undefined>()
  expectTypeOf<{ value: NumericValue }>().toMatchTypeOf<RuleTyping>()
})
