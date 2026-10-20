import { FormUploadedFile } from '@orieljs/http'
import { builtinRules, Rule, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'
import { png } from './support/headers'

const make = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules)
const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) => make(data, rules).passes()
const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>) => {
  const validator = make(data, rules)
  await validator.passes()
  return validator.errors().toObject()
}

enum Status {
  Draft = 'draft',
  Published = 'published',
}
enum Priority {
  Low,
  High,
}
const Size = { Small: 's', Large: 'l' } as const
enum Signed {
  Unknown = -1,
  Half = 1.5,
}

describe('Rule.enum()', () => {
  test("a string enum's values, a numeric enum's numbers or their text, an as-const object's values", async () => {
    expect(await passes({ status: 'draft' }, { status: [Rule.enum(Status)] })).toBe(true)
    expect(await passes({ status: 'Draft' }, { status: [Rule.enum(Status)] })).toBe(false)
    expect(await passes({ priority: 1 }, { priority: [Rule.enum(Priority)] })).toBe(true)
    expect(await passes({ priority: '1' }, { priority: [Rule.enum(Priority)] })).toBe(true)
    expect(await passes({ priority: 'High' }, { priority: [Rule.enum(Priority)] })).toBe(false)
    expect(await passes({ priority: 2 }, { priority: [Rule.enum(Priority)] })).toBe(false)
    expect(await passes({ size: 'l' }, { size: [Rule.enum(Size)] })).toBe(true)
    expect(await errors({ status: 'x' }, { status: [Rule.enum(Status)] })).toEqual({ status: ['The selected status is invalid.'] })
  })

  test("a negative or fractional member's name is not one of its values", async () => {
    expect(await passes({ sign: 'Unknown' }, { sign: [Rule.enum(Signed)] })).toBe(false)
    expect(await passes({ sign: 'Half' }, { sign: [Rule.enum(Signed)] })).toBe(false)
    expect(await passes({ sign: -1 }, { sign: [Rule.enum(Signed)] })).toBe(true)
    expect(await passes({ sign: '-1' }, { sign: [Rule.enum(Signed)] })).toBe(true)
    expect(await passes({ sign: 1.5 }, { sign: [Rule.enum(Signed)] })).toBe(true)
    expect(await passes({ sign: '1.5' }, { sign: [Rule.enum(Signed)] })).toBe(true)
  })

  test("a numeric member's text is exactly the number's text", async () => {
    expect(await passes({ priority: '1' }, { priority: [Rule.enum(Priority)] })).toBe(true)
    for (const text of ['1.0', ' 1', '01', '1e0', '+1', '.1e1']) {
      expect(await passes({ priority: text }, { priority: [Rule.enum(Priority)] })).toBe(false)
    }
  })

  test('only() and except() narrow the values', async () => {
    expect(await passes({ status: 'draft' }, { status: [Rule.enum(Status).only([Status.Published])] })).toBe(false)
    expect(await passes({ status: 'published' }, { status: [Rule.enum(Status).only(Status.Published)] })).toBe(true)
    expect(await passes({ status: 'draft' }, { status: [Rule.enum(Status).except([Status.Draft])] })).toBe(false)
    expect(await passes({ priority: '0' }, { priority: [Rule.enum(Priority).except(Priority.High)] })).toBe(true)
  })
})

describe('Rule.notIn(), Rule.contains(), Rule.doesntContain()', () => {
  test('as their string rules, values with commas included', async () => {
    expect(await passes({ role: 'admin' }, { role: [Rule.notIn(['admin', 'root'])] })).toBe(false)
    expect(await passes({ role: 'user' }, { role: [Rule.notIn(['admin', 'root'])] })).toBe(true)
    expect(await passes({ tags: ['a,b', 'c'] }, { tags: ['array', Rule.contains(['a,b'])] })).toBe(true)
    expect(await passes({ tags: ['c'] }, { tags: ['array', Rule.contains(['a,b'])] })).toBe(false)
    expect(await errors({ tags: ['x', 'root'] }, { tags: [Rule.doesntContain(['admin', 'root'])] })).toEqual({
      tags: ['The tags field must not contain any of the following: admin, root.'],
    })
    expect(await errors({ role: 'root' }, { role: [Rule.notIn(['root'])] })).toEqual({ role: ['The selected role is invalid.'] })
  })
})

describe('Rule.requiredIf(), Rule.excludeIf(), Rule.prohibitedIf()', () => {
  test('a boolean or a callback decides whether the rule applies', async () => {
    expect(await passes({}, { name: [Rule.requiredIf(true)] })).toBe(false)
    expect(await passes({}, { name: [Rule.requiredIf(() => false)] })).toBe(true)
    expect(await errors({}, { name: [Rule.requiredIf(true), 'string'] })).toEqual({ name: ['The name field is required.'] })
    const excluded = make({ name: 'x', vat: 'y' }, { name: 'string', vat: [Rule.excludeIf(true), 'integer'] })
    expect(await excluded.validated()).toEqual({ name: 'x' })
    expect(await passes({ secret: 'x' }, { secret: [Rule.prohibitedIf(() => true)] })).toBe(false)
    expect(await passes({ secret: 'x' }, { secret: [Rule.prohibitedIf(false)] })).toBe(true)
  })
})

describe('Rule.when() and Rule.unless()', () => {
  test("pick the rules, or the default rules, from a boolean or a callback given the data", async () => {
    const rules = (admin: boolean) => ({ name: ['required', Rule.when(admin, ['min:5'], 'max:3')] })
    expect(await passes({ name: 'abcd' }, rules(true))).toBe(false)
    expect(await passes({ name: 'abcdef' }, rules(true))).toBe(true)
    expect(await passes({ name: 'abcd' }, rules(false))).toBe(false)
    expect(await passes({ name: 'abc' }, rules(false))).toBe(true)
    const byData = { kind: 'string', code: [Rule.when((data) => data.kind === 'company', 'required|digits:8')] }
    expect(await passes({ kind: 'company' }, byData)).toBe(false)
    expect(await passes({ kind: 'person' }, byData)).toBe(true)
    expect(await passes({}, { code: [Rule.unless(true, ['required'])] })).toBe(true)
    expect(await passes({}, { code: [Rule.unless(false, ['required'])] })).toBe(false)
    expect(await passes({ code: 'x' }, { code: [Rule.when(true, [Rule.in(['a'])])] })).toBe(false)
  })
})

describe('Rule.array() and Rule.dimensions()', () => {
  test('Rule.array() is array, Rule.array(keys) array with those keys', async () => {
    expect(await passes({ tags: ['a'] }, { tags: [Rule.array(), 'in:a,b'] })).toBe(true)
    expect(await passes({ user: { name: 'x' } }, { user: [Rule.array(['name', 'email'])] })).toBe(true)
    expect(await passes({ user: { admin: true } }, { user: [Rule.array(['name', 'email'])] })).toBe(false)
  })

  test('Rule.dimensions() builds the dimensions rule, fluently or from an object', async () => {
    expect(Rule.dimensions().maxWidth(1000).ratio(3 / 2).toString()).toBe('dimensions:max_width=1000,ratio=1.5')
    expect(Rule.dimensions({ min_width: 100, min_height: 200 }).width(300).toString()).toBe('dimensions:min_width=100,min_height=200,width=300')
    const cover = new FormUploadedFile(new File([png(800, 400) as Uint8Array<ArrayBuffer>], 'cover.png', { type: 'image/png' }))
    expect(await passes({ cover }, { cover: ['image', Rule.dimensions().minWidth(800).ratio(2)] })).toBe(true)
    expect(await passes({ cover }, { cover: ['image', Rule.dimensions().maxHeight(300)] })).toBe(false)
    expect(await errors({ cover }, { cover: [Rule.dimensions({ width: 100 })] })).toEqual({ cover: ['The cover field has invalid image dimensions.'] })
  })
})
