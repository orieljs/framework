import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const validator = (data: Record<string, unknown>, rules: Record<string, unknown>, messages: Record<string, string> = {}, attributes: Record<string, string> = {}) =>
  new ValidatorImpl(data, rules as never, messages, attributes, builtinRules)

const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>, attributes: Record<string, string> = {}) => {
  const v = validator(data, rules, {}, attributes)
  await v.passes()
  return v.errors().toObject()
}

describe('a rule that names another field reads the same row when both sit under a wildcard', () => {
  test('after:items.*.starts_at compares each row with its own start', async () => {
    const data = {
      items: [
        { starts_at: '2026-01-01', ends_at: '2026-01-05' },
        { starts_at: '2026-02-10', ends_at: '2026-02-01' },
      ],
    }
    expect(Object.keys(await errors(data, { 'items.*.ends_at': 'date|after:items.*.starts_at' }))).toEqual(['items.1.ends_at'])
  })

  test('required_if:items.*.kind,company asks only the rows that are companies', async () => {
    const data = { items: [{ kind: 'person' }, { kind: 'company' }] }
    expect(await errors(data, { 'items.*.vat': 'required_if:items.*.kind,company' })).toEqual({
      'items.1.vat': ['The items.1.vat field is required when items.1.kind is company.'],
    })
  })

  test('same:matrix.*.*.a fills every wildcard in order', async () => {
    const data = { matrix: [[{ a: 1, b: 1 }], [{ a: 2, b: 3 }]] }
    expect(Object.keys(await errors(data, { 'matrix.*.*.b': 'same:matrix.*.*.a' }))).toEqual(['matrix.1.0.b'])
  })
})

describe("the other field's value, read as Laravel reads it", () => {
  test('required_if does nothing while the other field is missing', async () => {
    expect(await validator({}, { name: 'required_if:kind,company' }).passes()).toBe(true)
    expect(await validator({ kind: 'company' }, { name: 'required_if:kind,company' }).passes()).toBe(false)
  })

  test('true and false match a boolean, or a field that has the boolean rule', async () => {
    expect(await validator({ subscribe: true }, { email: 'required_if:subscribe,true' }).passes()).toBe(false)
    expect(await validator({ subscribe: false }, { email: 'required_if:subscribe,true' }).passes()).toBe(true)
    expect(await validator({ subscribe: '1' }, { subscribe: 'boolean', email: 'required_if:subscribe,true' }).passes()).toBe(false)
    expect(await validator({ subscribe: '0' }, { subscribe: 'boolean', email: 'required_if:subscribe,true' }).passes()).toBe(true)
    expect(await validator({ subscribe: '1' }, { email: 'required_if:subscribe,true' }).passes()).toBe(true)
  })

  test('null matches a null field, and numbers match their text', async () => {
    expect(await validator({ parent: null }, { reason: 'required_unless:parent,null' }).passes()).toBe(true)
    expect(await validator({ parent: 3 }, { reason: 'required_unless:parent,null' }).passes()).toBe(false)
    expect(await validator({ level: 2 }, { reason: 'required_if:level,2' }).passes()).toBe(false)
    expect(await validator({ level: '2.0' }, { reason: 'required_if:level,2' }).passes()).toBe(false)
    expect(await validator({ level: '3' }, { reason: 'required_if:level,2' }).passes()).toBe(true)
  })
})

describe("the messages name the other field as Laravel's do", () => {
  test('required_if: :other is the field (or its custom name), :value its value', async () => {
    expect(await errors({ type: 'company' }, { company_name: 'required_if:type,company' })).toEqual({
      company_name: ['The company name field is required when type is company.'],
    })
    expect(await errors({ type: 'company' }, { company_name: 'required_if:type,company' }, { type: 'account type' })).toEqual({
      company_name: ['The company name field is required when account type is company.'],
    })
    expect(await errors({ agree: true }, { signature: 'required_if:agree,true' })).toEqual({
      signature: ['The signature field is required when agree is true.'],
    })
  })

  test('required_unless lists the values; required_with names the fields', async () => {
    expect(await errors({ role: 'guest' }, { team: 'required_unless:role,admin,owner' })).toEqual({
      team: ['The team field is required unless role is in admin, owner.'],
    })
    expect(await errors({ first_name: 'Ann' }, { email: 'required_with:first_name,last_name' })).toEqual({
      email: ['The email field is required when first name / last name is present.'],
    })
  })

  test("same and different name the other field by its custom name; different reads as Laravel 12's", async () => {
    expect(await errors({ a: 1, b: 2 }, { b: 'same:a' }, { a: 'first value' })).toEqual({ b: ['The b field must match first value.'] })
    expect(await errors({ a: 1, b: 1 }, { b: 'different:a' })).toEqual({ b: ['The b field and a must be different.'] })
  })

  test("alpha_dash reads as Laravel 12's", async () => {
    expect(await errors({ slug: 'a b' }, { slug: 'alpha_dash' })).toEqual({
      slug: ['The slug field must only contain letters, numbers, dashes, and underscores.'],
    })
  })
})

test('confirmed takes the name of the confirming field, as Laravel 12', async () => {
  expect(await validator({ password: 'x', repeat_password: 'x' }, { password: 'confirmed:repeat_password' }).passes()).toBe(true)
  expect(await validator({ password: 'x', password_confirmation: 'x' }, { password: 'confirmed:repeat_password' }).passes()).toBe(false)
  expect(await validator({ password: 'x', password_confirmation: 'x' }, { password: 'confirmed' }).passes()).toBe(true)
})
