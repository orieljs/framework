import type { InValue, InferRuleType, InferValidatedType, NumericValue, ValidationRuleTypes } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('the format rules let a string through', () => {
  expectTypeOf<InferRuleType<'json'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'ip'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'ipv4'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'ipv6'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'mac_address'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'ulid'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'timezone:Europe'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'hex_color'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'active_url'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'nullable|ascii'>>().toEqualTypeOf<string | number | null>()
})

test('the date rules: the comparisons and date_format take text or a number (a timestamp); date takes text', () => {
  expectTypeOf<InferRuleType<'after_or_equal:today'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'before_or_equal:ends_at'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'date_equals:2026-01-01'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'before:tomorrow'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'after:2020-01-01'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'date|after:2020-01-01'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'date_format:Y-m-d'>>().toEqualTypeOf<string | number>()
  expectTypeOf<InferRuleType<'string|date_format:Y-m-d'>>().toEqualTypeOf<string>()
})

test('the number rules: a number or its text; strict integer and numeric take numbers only', () => {
  expectTypeOf<InferRuleType<'decimal:2'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'multiple_of:5'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'digits_between:4,6'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'max_digits:3'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'min_digits:3'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'integer:strict'>>().toEqualTypeOf<number>()
  expectTypeOf<InferRuleType<'numeric:strict'>>().toEqualTypeOf<number>()
  expectTypeOf<InferRuleType<'boolean:strict'>>().toEqualTypeOf<boolean>()
  expectTypeOf<InferRuleType<'integer'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'boolean'>>().toEqualTypeOf<boolean | 0 | 1 | '0' | '1'>()
})

test('the array rules: a list, or an object with the keys named', () => {
  expectTypeOf<InferRuleType<'list'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'contains:a'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'doesnt_contain:a'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'array'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'array:name,email'>>().toEqualTypeOf<{ name?: unknown; email?: unknown }>()
  expectTypeOf<InferRuleType<'required_array_keys:id,name'>>().toEqualTypeOf<{ id: unknown; name: unknown }>()
  expectTypeOf<InferRuleType<'in_array_keys:id'>>().toEqualTypeOf<Record<string, unknown>>()
})

test('declined lets its six values through and is required, like accepted', () => {
  expectTypeOf<InferRuleType<'declined'>>().toEqualTypeOf<false | 0 | 'no' | 'off' | '0' | 'false'>()
  const _rules = { optout: 'declined' } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ optout: false | 0 | 'no' | 'off' | '0' | 'false' }>()
})

test('presence: present keeps the key, filled rules out null, missing and exclude leave the key out, prohibited is empty', () => {
  const _rules = {
    note: 'present|nullable|string',
    nick: 'filled|nullable|string',
    legacy: 'missing',
    internal: 'exclude|string',
    secret: 'prohibited',
    title: 'required|string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    note: string | null
    nick?: string
    secret?: null | string | [] | Record<string, never>
    title: string
  }>()
})

test('prohibited lets through what is missing or empty: null, blank or whitespace-only text, [] and {}', () => {
  expectTypeOf<ValidationRuleTypes['prohibited']>().toEqualTypeOf<{ value: null | string | [] | Record<string, never> }>()
  expectTypeOf<InferRuleType<'prohibited'>>().toEqualTypeOf<null | string | [] | Record<string, never>>()
  expectTypeOf({}).toExtend<InferRuleType<'prohibited'>>()
  expectTypeOf('   ').toExtend<InferRuleType<'prohibited'>>()
  const _rules = { secret: 'prohibited' } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ secret?: null | string | [] | Record<string, never> }>()
})

test('rules that only check, or that apply under a condition, change nothing', () => {
  expectTypeOf<InferRuleType<'string|starts_with:a|not_regex:/x/|distinct'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'integer|gt:min|lte:10'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'required_if_accepted:terms|string'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'exclude_if:kind,person|string'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'prohibited_unless:role,admin|string'>>().toEqualTypeOf<string>()
})

test('sometimes may leave the key out; in with a list known only as a string narrows nothing', () => {
  expectTypeOf<ValidationRuleTypes['sometimes']>().toEqualTypeOf<{ presence: 'optional' }>()
  const _rules = { name: 'sometimes|required|string' } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ name?: string }>()
  expectTypeOf<InValue<string>>().toEqualTypeOf<unknown>()
  expectTypeOf<InValue<'1' | 'a'>>().toEqualTypeOf<'1' | 'a' | 1>()
})
