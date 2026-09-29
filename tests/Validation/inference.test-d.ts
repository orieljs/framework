import type { InferRuleType, InferValidatedType } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

test('recognized type markers map to their TS type', () => {
  expectTypeOf<InferRuleType<'required|string'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'required|integer'>>().toEqualTypeOf<number>()
  expectTypeOf<InferRuleType<'numeric'>>().toEqualTypeOf<number>()
  expectTypeOf<InferRuleType<'boolean'>>().toEqualTypeOf<boolean>()
  expectTypeOf<InferRuleType<'array'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'email'>>().toEqualTypeOf<string>()
})

test('nullable adds | null, independent of required/sometimes', () => {
  expectTypeOf<InferRuleType<'nullable|integer'>>().toEqualTypeOf<number | null>()
  expectTypeOf<InferRuleType<'sometimes|nullable|string'>>().toEqualTypeOf<string | null>()
})

test('an unrecognized rule name falls back to unknown', () => {
  expectTypeOf<InferRuleType<'uuid'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'confirmed'>>().toEqualTypeOf<unknown>()
})

test('InferValidatedType maps every string-rule field of a Rules object', () => {
  // Only used as `typeof _rules` below (a type position) — underscore-prefixed so
  // @typescript-eslint/no-unused-vars doesn't flag it as an unused runtime binding.
  const _rules = {
    name: 'required|string',
    age: 'nullable|integer',
    tags: 'array',
  } as const
  type T = InferValidatedType<typeof _rules>
  expectTypeOf<T>().toEqualTypeOf<{ name: string; age: number | null; tags: unknown[] }>()
})

test('an array-form (mixed string/ValidationRule) field falls back to unknown — a documented limit', () => {
  const _rules = { role: ['required', { validate: () => {} }] } as const
  type T = InferValidatedType<typeof _rules>
  expectTypeOf<T>().toEqualTypeOf<{ role: unknown }>()
})

test('a non-literal rule string (no as const) infers unknown, not unknown[] or | null', () => {
  expectTypeOf<InferRuleType<string>>().toEqualTypeOf<unknown>()
  const _rules: { name: string; age: string } = { name: 'required|string', age: 'nullable|integer' }
  type T = InferValidatedType<typeof _rules>
  expectTypeOf<T>().toEqualTypeOf<{ name: unknown; age: unknown }>()
})
