import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules).passes()

const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>) => {
  const validator = new ValidatorImpl(data, rules as never, {}, {}, builtinRules)
  await validator.passes()
  return validator.errors().toObject()
}

describe('present, filled and missing', () => {
  test('present: the key must be there, whatever its value', async () => {
    expect(await passes({}, { note: 'present' })).toBe(false)
    expect(await passes({ note: null }, { note: 'present' })).toBe(true)
    expect(await passes({ note: '' }, { note: 'present' })).toBe(true)
    expect(await passes({ note: null }, { note: 'present|nullable|string' })).toBe(true)
    expect(await errors({}, { note: 'present' })).toEqual({ note: ['The note field must be present.'] })
  })

  test('present_if, present_unless, present_with and present_with_all', async () => {
    expect(await passes({ kind: 'company' }, { vat: 'present_if:kind,company' })).toBe(false)
    expect(await passes({ kind: 'person' }, { vat: 'present_if:kind,company' })).toBe(true)
    expect(await passes({ kind: 'company' }, { vat: 'present_unless:kind,person' })).toBe(false)
    expect(await passes({ kind: 'person' }, { vat: 'present_unless:kind,person' })).toBe(true)
    expect(await passes({ country: null }, { vat: 'present_with:kind,country' })).toBe(false)
    expect(await passes({ kind: 'x' }, { vat: 'present_with_all:kind,country' })).toBe(true)
    expect(await passes({ kind: 'x', country: 'y' }, { vat: 'present_with_all:kind,country' })).toBe(false)
    expect(await errors({ kind: 'company' }, { vat: 'present_if:kind,company' })).toEqual({ vat: ['The vat field must be present when kind is company.'] })
    expect(await errors({ kind: 'company' }, { vat: 'present_unless:kind,person' })).toEqual({ vat: ['The vat field must be present unless kind is person.'] })
    expect(await errors({ kind: 'x' }, { vat: 'present_with:kind,country' })).toEqual({ vat: ['The vat field must be present when kind / country is present.'] })
    expect(await errors({ kind: 'x', country: 'y' }, { vat: 'present_with_all:kind,country' })).toEqual({
      vat: ['The vat field must be present when kind / country are present.'],
    })
  })

  test('filled: a key that is there must have a value; a missing one passes', async () => {
    expect(await passes({}, { nick: 'filled' })).toBe(true)
    expect(await passes({ nick: 'Ann' }, { nick: 'filled' })).toBe(true)
    for (const empty of ['', '   ', null, [], {}]) expect(await passes({ nick: empty }, { nick: 'filled' }), String(empty)).toBe(false)
    expect(await errors({ nick: '' }, { nick: 'filled' })).toEqual({ nick: ['The nick field must have a value.'] })
  })

  test('missing and its conditions: the key must not be there at all', async () => {
    expect(await passes({}, { legacy: 'missing' })).toBe(true)
    expect(await passes({ legacy: null }, { legacy: 'missing' })).toBe(false)
    expect(await passes({ mode: 'strict', legacy: 1 }, { legacy: 'missing_if:mode,strict' })).toBe(false)
    expect(await passes({ mode: 'loose', legacy: 1 }, { legacy: 'missing_if:mode,strict' })).toBe(true)
    expect(await passes({ mode: 'strict', legacy: 1 }, { legacy: 'missing_unless:mode,loose' })).toBe(false)
    expect(await passes({ mode: 'x', legacy: 1 }, { legacy: 'missing_with:mode' })).toBe(false)
    expect(await passes({ legacy: 1 }, { legacy: 'missing_with:mode' })).toBe(true)
    expect(await passes({ mode: 'x', legacy: 1 }, { legacy: 'missing_with_all:mode,level' })).toBe(true)
    expect(await errors({ legacy: 1 }, { legacy: 'missing' })).toEqual({ legacy: ['The legacy field must be missing.'] })
    expect(await errors({ mode: 'strict', legacy: 1 }, { legacy: 'missing_if:mode,strict' })).toEqual({ legacy: ['The legacy field must be missing when mode is strict.'] })
    expect(await errors({ mode: 'x', legacy: 1 }, { legacy: 'missing_unless:mode,loose' })).toEqual({ legacy: ['The legacy field must be missing unless mode is loose.'] })
    expect(await errors({ mode: 'x', level: 1, legacy: 1 }, { legacy: 'missing_with_all:mode,level' })).toEqual({
      legacy: ['The legacy field must be missing when mode / level are present.'],
    })
  })
})

describe('prohibited and prohibits', () => {
  test('prohibited: missing or empty', async () => {
    for (const empty of [undefined, null, '', []]) expect(await passes(empty === undefined ? {} : { secret: empty }, { secret: 'prohibited' })).toBe(true)
    expect(await passes({ secret: 'x' }, { secret: 'prohibited' })).toBe(false)
    expect(await passes({ secret: 0 }, { secret: 'prohibited' })).toBe(false)
    expect(await errors({ secret: 'x' }, { secret: 'prohibited' })).toEqual({ secret: ['The secret field is prohibited.'] })
  })

  test('prohibited_if, prohibited_unless, prohibited_if_accepted, prohibited_if_declined', async () => {
    expect(await passes({ role: 'guest', secret: 'x' }, { secret: 'prohibited_if:role,guest' })).toBe(false)
    expect(await passes({ role: 'admin', secret: 'x' }, { secret: 'prohibited_if:role,guest' })).toBe(true)
    expect(await passes({ role: 'guest', secret: 'x' }, { secret: 'prohibited_unless:role,admin,owner' })).toBe(false)
    expect(await passes({ role: 'owner', secret: 'x' }, { secret: 'prohibited_unless:role,admin,owner' })).toBe(true)
    expect(await passes({ free: 'yes', fee: 5 }, { fee: 'prohibited_if_accepted:free' })).toBe(false)
    expect(await passes({ free: 'no', fee: 5 }, { fee: 'prohibited_if_accepted:free' })).toBe(true)
    expect(await passes({ paid: false, fee: 5 }, { fee: 'prohibited_if_declined:paid' })).toBe(false)
    expect(await errors({ role: 'guest', secret: 'x' }, { secret: 'prohibited_if:role,guest' })).toEqual({ secret: ['The secret field is prohibited when role is guest.'] })
    expect(await errors({ role: 'guest', secret: 'x' }, { secret: 'prohibited_unless:role,admin,owner' })).toEqual({
      secret: ['The secret field is prohibited unless role is in admin, owner.'],
    })
    expect(await errors({ free: 'on', fee: 5 }, { fee: 'prohibited_if_accepted:free' })).toEqual({ fee: ['The fee field is prohibited when free is accepted.'] })
    expect(await errors({ paid: 'no', fee: 5 }, { fee: 'prohibited_if_declined:paid' })).toEqual({ fee: ['The fee field is prohibited when paid is declined.'] })
  })

  test('prohibits: while the field has a value, the fields named must be missing or empty', async () => {
    expect(await passes({ email: 'a@b.c', phone: '' }, { email: 'prohibits:phone,fax' })).toBe(true)
    expect(await passes({ email: 'a@b.c', fax: '1' }, { email: 'prohibits:phone,fax' })).toBe(false)
    expect(await passes({ email: '', fax: '1' }, { email: 'prohibits:phone,fax' })).toBe(true)
    expect(await errors({ email: 'a@b.c', fax: '1' }, { email: 'prohibits:phone,fax' })).toEqual({ email: ['The email field prohibits phone / fax from being present.'] })
  })
})

describe('accepted and declined, and the required rules that follow them', () => {
  test('required_if_accepted and required_if_declined', async () => {
    expect(await passes({ terms: 'yes' }, { name: 'required_if_accepted:terms' })).toBe(false)
    expect(await passes({ terms: 'no' }, { name: 'required_if_accepted:terms' })).toBe(true)
    expect(await passes({ newsletter: 'off' }, { reason: 'required_if_declined:newsletter' })).toBe(false)
    expect(await errors({ terms: true }, { name: 'required_if_accepted:terms' })).toEqual({ name: ['The name field is required when terms is accepted.'] })
    expect(await errors({ newsletter: 0 }, { reason: 'required_if_declined:newsletter' })).toEqual({ reason: ['The reason field is required when newsletter is declined.'] })
  })

  test('accepted_if, declined and declined_if', async () => {
    expect(await passes({ role: 'admin' }, { terms: 'accepted_if:role,admin' })).toBe(false)
    expect(await passes({ role: 'admin', terms: 'on' }, { terms: 'accepted_if:role,admin' })).toBe(true)
    expect(await passes({ role: 'user' }, { terms: 'accepted_if:role,admin' })).toBe(true)
    for (const no of ['no', 'off', '0', 0, false, 'false']) expect(await passes({ optin: no }, { optin: 'declined' })).toBe(true)
    for (const other of [undefined, 'yes', 1, '', 'nope']) expect(await passes(other === undefined ? {} : { optin: other }, { optin: 'declined' })).toBe(false)
    expect(await passes({ region: 'eu', optin: 'yes' }, { optin: 'declined_if:region,eu' })).toBe(false)
    expect(await errors({ role: 'admin' }, { terms: 'accepted_if:role,admin' })).toEqual({ terms: ['The terms field must be accepted when role is admin.'] })
    expect(await errors({ optin: 'yes' }, { optin: 'declined' })).toEqual({ optin: ['The optin field must be declined.'] })
    expect(await errors({ region: 'eu', optin: 'yes' }, { optin: 'declined_if:region,eu' })).toEqual({ optin: ['The optin field must be declined when region is eu.'] })
  })
})

test('required fails on blank text and an empty object, as Laravel', async () => {
  expect(await passes({ name: '   ' }, { name: 'required' })).toBe(false)
  expect(await passes({ meta: {} }, { meta: 'required' })).toBe(false)
  expect(await passes({ meta: { a: 1 } }, { meta: 'required' })).toBe(true)
})
