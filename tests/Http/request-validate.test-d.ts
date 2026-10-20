import type { HttpRequest, NumericValue, Rules } from '@orieljs/contracts'
import { request } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

test('request().validate() types the data from the rules it is given, with no as const', () => {
  expectTypeOf(request().validate({ title: 'required|string|max:255', tags: ['nullable', 'array'], 'tags.*': 'integer' })).resolves.toEqualTypeOf<{
    title: string
    tags?: NumericValue[] | null
  }>()
  expectTypeOf(request().validate({ email: ['required', 'email'], remember: 'boolean' }, { 'email.required': 'Give us your email.' })).resolves.toEqualTypeOf<{
    email: string
    remember?: boolean | 0 | 1 | '0' | '1'
  }>()
})

test('rules known only as Rules give Record<string, unknown>, through the contract too', () => {
  const rules: Rules = { title: 'required|string' }
  expectTypeOf(request().validate(rules)).resolves.toEqualTypeOf<Record<string, unknown>>()
  expectTypeOf(({} as HttpRequest).validate({ title: 'required|string' })).resolves.toEqualTypeOf<{ title: string }>()
})
