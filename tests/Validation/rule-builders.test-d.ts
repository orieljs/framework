import type { UploadedFile } from '@orieljs/contracts'
import { type InferValidatedType, Rule } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

enum Status {
  Draft = 'draft',
  Published = 'published',
}
enum Priority {
  Low,
  High,
}
const Size = { Small: 's', Large: 'l' } as const

test("Rule.enum() lets the enum's values through, and a numeric enum's text", () => {
  const _rules = {
    status: ['required', Rule.enum(Status)],
    priority: ['required', Rule.enum(Priority).only([Priority.High])],
    size: [Rule.enum(Size)],
  } as const
  type Data = InferValidatedType<typeof _rules>
  expectTypeOf<Data['status']>().toEqualTypeOf<Status>()
  expectTypeOf<Data['priority']>().toEqualTypeOf<Priority | '0' | '1'>()
  expectTypeOf<Data['size']>().toEqualTypeOf<'s' | 'l' | undefined>()
  const _data: Data = { status: Status.Draft, priority: '1' }
  // @ts-expect-error status is required
  const _missing: Data = { priority: Priority.High }
})

test('Rule.array(), Rule.contains(), Rule.dimensions() set their types; the conditional builders change nothing', () => {
  const _rules = {
    tags: ['required', Rule.array()],
    user: ['required', Rule.array(['name', 'email'])],
    roles: [Rule.contains(['admin']), Rule.doesntContain(['root'])],
    cover: [Rule.dimensions().maxWidth(100)],
    name: ['string', Rule.requiredIf(true)],
    vat: ['string', Rule.excludeIf(false), Rule.prohibitedIf(false)],
    code: ['string', Rule.when(true, ['min:3']), Rule.unless(false, 'max:5')],
    role: ['string', Rule.notIn(['root'])],
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    tags: unknown[]
    user: { name?: unknown; email?: unknown }
    roles?: unknown[]
    cover?: UploadedFile
    name?: string
    vat?: string
    code?: string
    role?: string
  }>()
})

test("Rule.excludeIf() makes its key optional, even with required, as the exclude_if string does", () => {
  const _rules = {
    appointment_date: ['required', 'date', Rule.excludeIf(true)],
    doctor_name: 'exclude_if:has_appointment,false|required|string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    appointment_date?: string
    doctor_name?: string
  }>()
})
