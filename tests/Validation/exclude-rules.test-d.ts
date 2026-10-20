import type { InferValidatedType } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

test("exclude_if: Laravel's appointment example types the excluded key as optional, even with required", () => {
  const _rules = {
    has_appointment: 'required|boolean',
    appointment_date: 'exclude_if:has_appointment,false|required|date',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    has_appointment: boolean | 0 | 1 | '0' | '1'
    appointment_date?: string
  }>()
})

test('exclude_unless, exclude_with and exclude_without may leave the key out too', () => {
  const _rules = {
    vat: 'exclude_unless:kind,company|required|string',
    password: 'exclude_with:token|required|string',
    phone: ['exclude_without:email', 'required', 'string'],
    name: 'required|string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    vat?: string
    password?: string
    phone?: string
    name: string
  }>()
})

test("a parent an exclude rule may leave out stays optional, whatever its children's rules", () => {
  const _rules = { user: 'exclude_if:guest,1', 'user.name': 'required|string' } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ user?: { name: string } }>()
})
