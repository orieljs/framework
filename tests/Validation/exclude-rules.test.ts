import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const make = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules)

describe('exclude and its conditions take a field out of the validated data, and skip its other rules', () => {
  test('exclude: never validated, never returned', async () => {
    const validator = make({ internal: 'x', name: 'Ann' }, { internal: 'exclude|integer', name: 'string' })
    expect(await validator.passes()).toBe(true)
    expect(await validator.validated()).toEqual({ name: 'Ann' })
  })

  test("exclude_if: Laravel's appointment example", async () => {
    const rules = {
      has_appointment: 'required|boolean',
      appointment_date: 'exclude_if:has_appointment,false|required|date',
      doctor_name: 'exclude_if:has_appointment,false|required|string',
    }
    const without = make({ has_appointment: false, doctor_name: 'Ignored' }, rules)
    expect(await without.passes()).toBe(true)
    expect(await without.validated()).toEqual({ has_appointment: false })
    const withOne = make({ has_appointment: true }, rules)
    expect(withOne.errors().toObject()).toEqual({})
    expect(await withOne.passes()).toBe(false)
    expect(Object.keys(withOne.errors().toObject())).toEqual(['appointment_date', 'doctor_name'])
  })

  test('exclude_if does nothing while the other field is missing; exclude_unless excludes unless it matches', async () => {
    expect(await make({ vat: 'x' }, { vat: 'exclude_if:kind,person|required' }).validated()).toEqual({ vat: 'x' })
    expect(await make({ kind: 'person', vat: 'x' }, { vat: 'exclude_unless:kind,company' }).validated()).toEqual({})
    expect(await make({ kind: 'company', vat: 'x' }, { vat: 'exclude_unless:kind,company' }).validated()).toEqual({ vat: 'x' })
  })

  test('exclude_with: while the other key is there; exclude_without: while any field named is empty', async () => {
    expect(await make({ token: 't', password: 'p' }, { password: 'exclude_with:token|required' }).validated()).toEqual({})
    expect(await make({ password: 'p' }, { password: 'exclude_with:token|required' }).validated()).toEqual({ password: 'p' })
    expect(await make({ password: 'p' }, { password: 'exclude_without:email' }).validated()).toEqual({})
    expect(await make({ email: '', password: 'p' }, { password: 'exclude_without:email' }).validated()).toEqual({})
    expect(await make({ email: 'a@b.c', password: 'p' }, { password: 'exclude_without:email' }).validated()).toEqual({ password: 'p' })
  })

  test("an excluded field's children are skipped too", async () => {
    const validator = make({ guest: '1', user: { email: 'nope' } }, { user: 'exclude_if:guest,1', 'user.name': 'required', 'user.email': 'email' })
    expect(await validator.passes()).toBe(true)
    expect(await validator.validated()).toEqual({})
  })

  test("an excluded child is taken out of its parent's value, and the input is left alone", async () => {
    const data = { mode: 'public', profile: { name: 'Ann', secret: 'x' }, items: [{ id: 1 }, { id: 2, draft: true }, { id: 3 }] }
    const validator = make(data, {
      mode: 'required',
      profile: 'required',
      'profile.secret': 'exclude_if:mode,public',
      items: 'array',
      'items.*': 'exclude_if:items.*.draft,true',
    })
    expect(await validator.validated()).toEqual({ mode: 'public', profile: { name: 'Ann' }, items: [{ id: 1 }, { id: 3 }] })
    expect(data.profile).toEqual({ name: 'Ann', secret: 'x' })
    expect(data.items).toHaveLength(3)
  })

  test('a list stays a list when its excluded rows are dropped, with or without a rule on the list itself', async () => {
    const items = () => [{ id: 1 }, { id: 2, draft: true }, { id: 3 }]
    const exclude = 'exclude_if:items.*.draft,true'
    expect(await make({ items: items() }, { 'items.*.id': 'required', 'items.*': exclude }).validated()).toEqual({ items: [{ id: 1 }, { id: 3 }] })
    expect(await make({ items: items() }, { 'items.*': exclude }).validated()).toEqual({ items: [{ id: 1 }, { id: 3 }] })
    const rows = [{ tags: [{ v: 'a' }, { v: 'b', hide: true }, { v: 'c' }] }, { tags: [{ v: 'd', hide: true }] }]
    expect(await make({ rows }, { 'rows.*.tags.*': 'exclude_if:rows.*.tags.*.hide,true' }).validated()).toEqual({
      rows: [{ tags: [{ v: 'a' }, { v: 'c' }] }, { tags: [] }],
    })
    const drafts = [{ draft: true }, { draft: true }]
    expect(await make({ items: drafts }, { items: 'array', 'items.*': exclude }).validated()).toEqual({ items: [] })
    expect(await make({ items: drafts }, { 'items.*': exclude }).validated()).toEqual({ items: [] })
    // A sparse match keeps its index keys, and the excluded row leaves no mark behind.
    const sparse = make({ items: [{ draft: true }, { id: 2 }, { id: 3 }] }, { 'items.0': 'exclude_if:items.0.draft,true', 'items.2': 'required' })
    expect(await sparse.validated()).toStrictEqual({ items: { 2: { id: 3 } } })
  })

  test('a field is excluded by its own path or a parent path only, never by a key that merely starts the same', async () => {
    const validator = make(
      { guest: '1', user: { name: 'Ann' }, username: 'ann', users: [{ id: 1 }] },
      { user: 'exclude_if:guest,1', 'user.name': 'required', username: 'required', users: 'array', 'users.*.id': 'integer' },
    )
    expect(await validator.passes()).toBe(true)
    expect(await validator.validated()).toEqual({ username: 'ann', users: [{ id: 1 }] })
  })

  test('twenty thousand rows, half of them excluded, validate at once', async () => {
    const items = Array.from({ length: 20_000 }, (_, index) => ({ type: index % 2 === 0 ? 'sale' : 'gift', price: index }))
    const validator = make({ items }, { items: 'array', 'items.*': 'exclude_unless:items.*.type,sale', 'items.*.price': 'integer' })
    const started = performance.now()
    expect(await validator.passes()).toBe(true)
    const validated = await validator.validated<{ items: Array<{ type: string; price: number }> }>()
    expect(performance.now() - started).toBeLessThan(5000)
    expect(validated.items).toHaveLength(10_000)
    expect(validated.items.every((item) => item.type === 'sale')).toBe(true)
    expect(validated.items.slice(0, 2)).toEqual([{ type: 'sale', price: 0 }, { type: 'sale', price: 2 }])
    expect(validated.items.at(-1)).toEqual({ type: 'sale', price: 19_998 })
  }, 120_000)

  test('long object keys full of dots, under a wildcard with a firing exclusion, are looked up at once', async () => {
    // A wildcard over an object expands to its keys, and a client's keys may hold dots: ten keys of 100,000 characters.
    const items = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`${index}.${'a.'.repeat(50_000)}`, { type: 'gift', price: 1 }]))
    const validator = make({ items }, { 'items.*': 'exclude_unless:items.*.type,sale', 'items.*.price': 'integer' })
    const started = performance.now()
    expect(await validator.passes()).toBe(true)
    expect(await validator.validated()).toEqual({})
    expect(performance.now() - started).toBeLessThan(2000)
  }, 120_000)

  test('a list of 150,000 rows closes up around its excluded row', async () => {
    const items = Array.from({ length: 150_000 }, (_, index) => ({ id: index, draft: index === 1 }))
    const validated = await make({ items }, { 'items.*': 'exclude_if:items.*.draft,true' }).validated<{ items: Array<{ id: number }> }>()
    expect(validated.items).toHaveLength(149_999)
    expect(validated.items.slice(0, 2)).toEqual([{ id: 0, draft: false }, { id: 2, draft: false }])
    expect(validated.items.at(-1)).toEqual({ id: 149_999, draft: false })
  }, 60_000)

  test('a rule that fails before the exclude rule keeps its message, as in Laravel (write exclude rules first)', async () => {
    const validator = make({ kind: 'person' }, { vat: 'required|exclude_if:kind,person' })
    expect(await validator.passes()).toBe(false)
    expect(validator.errors().toObject()).toEqual({ vat: ['The vat field is required.'] })
  })
})
