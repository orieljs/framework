import type { BuiltinRule } from '@orieljs/validation'
import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { afterEach, describe, expect, test } from 'vitest'
import { FakeUploadedFile } from './support/FakeUploadedFile'
import { png } from './support/headers'

function make(data: Record<string, unknown>, rules: Record<string, string | ReadonlyArray<unknown>>, messages = {}, attributes = {}) {
  return new ValidatorImpl(data, rules as never, messages, attributes, builtinRules)
}

describe('passes/fails/errors', () => {
  test('passes() is true and errors() is empty when every rule passes', async () => {
    const v = make({ name: 'Ann' }, { name: 'required|string' })
    expect(await v.passes()).toBe(true)
    expect(v.errors().isEmpty()).toBe(true)
  })

  test('fails() is true and errors() is populated when a rule fails', async () => {
    const v = make({}, { name: 'required' })
    expect(await v.fails()).toBe(true)
    expect(v.errors().has('name')).toBe(true)
    expect(v.errors().first('name')).toBe('The name field is required.')
  })

  test('a passing and a failing field both report correctly in one run', async () => {
    const v = make({ name: 'Ann' }, { name: 'required', email: 'required' })
    await v.passes()
    expect(v.errors().has('name')).toBe(false)
    expect(v.errors().has('email')).toBe(true)
  })

  test('passes()/fails()/errors() are memoized: rules only run once', async () => {
    let calls = 0
    const counting: Record<string, BuiltinRule> = {
      ...builtinRules,
      count: { validate: () => { calls++; return true }, messageKey: () => 'count' },
    }
    const v = new ValidatorImpl({ x: 1 }, { x: 'count' } as never, {}, {}, counting)
    await v.passes()
    await v.passes()
    await v.fails()
    expect(calls).toBe(1)
  })
})

describe('bail (stops only that field, not the whole request)', () => {
  test('without bail, every failing non-implicit rule on a present field is reported', async () => {
    const v = make({ email: 'ab' }, { email: 'required|email|min:5' })
    await v.fails()
    expect(v.errors().get('email')).toHaveLength(2)
  })

  test('with bail, only the first failing rule on that field is reported', async () => {
    const v = make({ email: '' }, { email: 'bail|required|email|min:5' })
    await v.fails()
    expect(v.errors().get('email')).toHaveLength(1)
    expect(v.errors().first('email')).toBe('The email field is required.')
  })

  test('bail on one field never stops validation of a different field', async () => {
    const v = make({ email: '' }, { email: 'bail|required', name: 'required' })
    await v.fails()
    expect(v.errors().has('email')).toBe(true)
    expect(v.errors().has('name')).toBe(true)
  })
})

describe('nullable (never swallows a required failure)', () => {
  test('nullable skips a format rule when the value is null', async () => {
    const v = make({ age: null }, { age: 'nullable|integer' })
    expect(await v.passes()).toBe(true)
  })

  test('an explicit null without nullable still fails a type rule (Laravel)', async () => {
    const v = make({ age: null }, { age: 'integer' })
    expect(await v.fails()).toBe(true)
    expect(v.errors().get('age')).toEqual(['The age field must be an integer.'])
  })

  test('a missing field with required|nullable still fails required', async () => {
    const v = make({}, { name: 'required|nullable|string' })
    expect(await v.fails()).toBe(true)
    expect(v.errors().get('name')).toEqual(['The name field is required.'])
  })

  test('required + nullable still fails on null — nullable is not a silent opt-out of required', async () => {
    const v = make({ name: null }, { name: 'required|nullable|string' })
    expect(await v.fails()).toBe(true)
    expect(v.errors().get('name')).toEqual(['The name field is required.'])
  })
})

describe('missing and blank fields (Laravel: only implicit rules run on them)', () => {
  test('a missing field with required|string|max:255 reports exactly the required error', async () => {
    const v = make({}, { name: 'required|string|max:255' })
    await v.fails()
    expect(v.errors().get('name')).toEqual(['The name field is required.'])
  })

  test('an optional field with only non-implicit rules passes when absent', async () => {
    const v = make({}, { nickname: 'string|max:20', email: 'email', age: 'integer' })
    expect(await v.passes()).toBe(true)
    expect(await v.validated()).toEqual({})
  })

  test('an empty string with required|email|min:5 reports only the required error', async () => {
    const v = make({ email: '' }, { email: 'required|email|min:5' })
    await v.fails()
    expect(v.errors().get('email')).toEqual(['The email field is required.'])
  })

  test('a blank (whitespace-only) string skips non-implicit rules when nothing requires it', async () => {
    const v = make({ nickname: '   ' }, { nickname: 'string|min:5|alpha' })
    expect(await v.passes()).toBe(true)
  })

  test('a ValidationRule object is skipped for a missing field', async () => {
    let ran = false
    const custom = { validate: () => { ran = true } }
    const v = make({}, { x: [custom] })
    expect(await v.passes()).toBe(true)
    expect(ran).toBe(false)
  })

  test('validation of a field stops after an implicit rule fails', async () => {
    const v = make({ type: 'company', name: '' }, { name: 'required_if:type,company|string|min:3' })
    await v.fails()
    expect(v.errors().get('name')).toEqual(['The name field is required when type is company.'])
  })

  test('a failing non-implicit rule does not stop the rules after it', async () => {
    const v = make({ code: 'a!' }, { code: 'alpha|min:5' })
    await v.fails()
    expect(v.errors().get('code')).toHaveLength(2)
  })
})

describe('sometimes', () => {
  test('a missing field with sometimes is skipped entirely — no error, absent from validated()', async () => {
    const v = make({}, { nickname: 'sometimes|string' })
    expect(await v.passes()).toBe(true)
    expect(await v.validated()).toEqual({})
  })

  test('a present field with sometimes is still validated', async () => {
    const v = make({ nickname: 5 }, { nickname: 'sometimes|string' })
    expect(await v.fails()).toBe(true)
  })
})

describe('wildcards (errors keyed by the concrete path)', () => {
  test('validates every expanded row and keys errors by items.<index>.<field>', async () => {
    const v = make({ items: [{ name: 'a' }, { name: '' }] }, { 'items.*.name': 'required|string' })
    await v.fails()
    expect(v.errors().has('items.0.name')).toBe(false)
    expect(v.errors().has('items.1.name')).toBe(true)
    expect(v.errors().has('items.*.name')).toBe(false)
  })
})

describe('custom messages and attributes', () => {
  test('an exact "field.rule" custom message wins over the default', async () => {
    const v = make({}, { email: 'required' }, { 'email.required': 'We need your email!' })
    await v.fails()
    expect(v.errors().first('email')).toBe('We need your email!')
  })

  test('a rule-name-only custom message applies to every field using that rule', async () => {
    const v = make({}, { email: 'required', name: 'required' }, { required: 'Please fill this in.' })
    await v.fails()
    expect(v.errors().first('email')).toBe('Please fill this in.')
    expect(v.errors().first('name')).toBe('Please fill this in.')
  })

  test('a custom attribute name replaces :attribute', async () => {
    const v = make({}, { email: 'required' }, {}, { email: 'email address' })
    await v.fails()
    expect(v.errors().first('email')).toBe('The email address field is required.')
  })
})

describe('after()', () => {
  test('runs after the normal rules and can add a failure via the extra fail() method', async () => {
    const v = make({ name: 'Ann' }, { name: 'required' })
    v.after((validator) => {
      ;(validator as ValidatorImpl).fail('name', 'Names must not be "Ann" for this test.')
    })
    expect(await v.fails()).toBe(true)
    expect(v.errors().first('name')).toBe('Names must not be "Ann" for this test.')
  })

  test('after() can be async', async () => {
    const v = make({}, {})
    let ran = false
    v.after(async () => {
      await Promise.resolve()
      ran = true
    })
    await v.passes()
    expect(ran).toBe(true)
  })
})

describe('mixed string/ValidationRule-object arrays', () => {
  test('a rule object runs alongside string rules', async () => {
    const custom = {
      validate: (_attr: string, value: unknown, fail: (m: string) => void) => {
        if (value !== 'expected') fail('Custom failure.')
      },
    }
    const v = make({ x: 'nope' }, { x: ['required', custom] })
    await v.fails()
    expect(v.errors().get('x')).toEqual(['Custom failure.'])
  })

  test("a rule object's fail() message has :attribute replaced, with the custom attribute names", async () => {
    const uppercase = {
      validate: (_attr: string, value: unknown, fail: (m: string) => void) => {
        if (value !== String(value).toUpperCase()) fail('The :attribute must be uppercase.')
      },
    }
    const v = make(
      { first_name: 'ada', items: [{ code: 'x' }], city: 'paris' },
      { first_name: [uppercase], 'items.*.code': [uppercase], city: [uppercase] },
      {},
      { city: 'town' },
    )
    await v.fails()
    expect(v.errors().toObject()).toEqual({
      first_name: ['The first name must be uppercase.'],
      'items.0.code': ['The items.0.code must be uppercase.'],
      city: ['The town must be uppercase.'],
    })
  })
})

describe('validated() (only keys with rules, reconstructed)', () => {
  test('excludes any key without a rule — no mass-assignment leak', async () => {
    const v = make({ name: 'Ann', is_admin: true }, { name: 'required|string' })
    expect(await v.validated()).toEqual({ name: 'Ann' })
  })

  test('reconstructs dotted keys into nested objects', async () => {
    const v = make({ user: { email: 'a@b.com' } }, { 'user.email': 'required|email' })
    expect(await v.validated()).toEqual({ user: { email: 'a@b.com' } })
  })

  test('reconstructs wildcard keys into a nested array', async () => {
    const v = make(
      { items: [{ name: 'a' }, { name: 'b' }] },
      { 'items.*.name': 'required|string' },
    )
    expect(await v.validated()).toEqual({ items: [{ name: 'a' }, { name: 'b' }] })
  })

  test('throws ValidationErrorImpl (kind "Validation", 422) when validation fails', async () => {
    const v = make({}, { email: 'required' })
    await expect(v.validated()).rejects.toMatchObject({
      kind: 'Validation',
      status: 422,
      errors: { email: ['The email field is required.'] },
    })
  })
})

describe('validated() never pollutes Object.prototype', () => {
  function assertPrototypeUntouched() {
    expect(({} as Record<string, unknown>).name).toBeUndefined()
    expect(Object.prototype).not.toHaveProperty('name')
  }

  afterEach(() => {
    delete (Object.prototype as Record<string, unknown>).name
  })

  test('a nested JSON "__proto__" key under a wildcard is treated as absent', async () => {
    const data = JSON.parse('{"items":{"__proto__":{"name":"polluted"}}}') as Record<string, unknown>
    const v = make(data, { 'items.*.name': 'required|string' })
    const result = await v.validated()
    assertPrototypeUntouched()
    expect(Object.keys(result)).toEqual([])
  })

  test('a top-level JSON "__proto__" key under a wildcard is treated as absent', async () => {
    const data = JSON.parse('{"__proto__":{"name":"polluted"},"ok":{"name":"fine"}}') as Record<string, unknown>
    const v = make(data, { '*.name': 'required|string' })
    const result = await v.validated()
    assertPrototypeUntouched()
    expect(result).toEqual({ ok: { name: 'fine' } })
  })

  test('"constructor" and "prototype" keys are skipped too', async () => {
    const data = JSON.parse('{"items":{"constructor":{"name":"x"},"prototype":{"name":"y"}}}') as Record<string, unknown>
    const v = make(data, { 'items.*.name': 'string' })
    expect(await v.validated()).toEqual({})
    assertPrototypeUntouched()
  })

  test('an explicit "__proto__" rule key never writes through to the prototype', async () => {
    const data = JSON.parse('{"__proto__":{"name":"polluted"}}') as Record<string, unknown>
    const v = make(data, { '__proto__.name': 'string' })
    await v.validated()
    assertPrototypeUntouched()
  })
})

describe('validated() keeps leaf values intact', () => {
  test('a file-like class instance survives by identity', async () => {
    const avatar = new FakeUploadedFile('me.png', 'image/png', 1024, png(1, 1))
    const v = make({ avatar }, { avatar: 'required|image' })
    const result = await v.validated<{ avatar: FakeUploadedFile }>()
    expect(result.avatar).toBe(avatar)
    expect(result.avatar).toBeInstanceOf(FakeUploadedFile)
    expect(typeof result.avatar.store).toBe('function')
  })

  test('a Date survives by identity', async () => {
    const when = new Date('2026-01-01T00:00:00Z')
    const v = make({ when }, { when: 'required' })
    expect((await v.validated<{ when: Date }>()).when).toBe(when)
  })

  test('a leaf object with "0"/"1" keys stays an object', async () => {
    const pair = { 0: 'a', 1: 'b' }
    const v = make({ pair }, { pair: 'required' })
    const result = await v.validated<{ pair: unknown }>()
    expect(Array.isArray(result.pair)).toBe(false)
    expect(result.pair).toEqual({ 0: 'a', 1: 'b' })
  })

  test('a parent rule plus a child rule keeps the whole parent (Laravel) without mutating the input', async () => {
    const data = { user: { name: 'Ann', role: 'admin' } }
    const v = make(data, { user: 'required', 'user.name': 'string' })
    const result = await v.validated<{ user: Record<string, unknown> }>()
    expect(result).toEqual({ user: { name: 'Ann', role: 'admin' } })
    expect(result.user).not.toBe(data.user)
    expect(data).toEqual({ user: { name: 'Ann', role: 'admin' } })
  })

  test('containers built from wildcard paths still become arrays', async () => {
    const v = make({ items: [{ tags: { 0: 'x' } }] }, { 'items.*.tags': 'required' })
    const result = await v.validated<{ items: Array<{ tags: unknown }> }>()
    expect(Array.isArray(result.items)).toBe(true)
    expect(Array.isArray(result.items[0]!.tags)).toBe(false)
  })
})

describe('unknown rule name', () => {
  test('throws a clear developer error instead of silently passing', async () => {
    const v = make({ x: 1 }, { x: 'not_a_real_rule' })
    await expect(v.passes()).rejects.toThrow(/not_a_real_rule/)
  })
})

describe('stopOnFirstFailure() and safe()', () => {
  test('stopOnFirstFailure() stops at the first failing field; after() still runs', async () => {
    const v = make({}, { title: 'required', body: 'required' }).stopOnFirstFailure()
    v.after((validator) => validator.fail('extra', 'After ran.'))
    expect(await v.fails()).toBe(true)
    expect(v.errors().toObject()).toEqual({ title: ['The title field is required.'], extra: ['After ran.'] })
    const all = make({}, { title: 'required', body: 'required' }).stopOnFirstFailure(false)
    expect(await all.fails()).toBe(true)
    expect(Object.keys(all.errors().toObject())).toEqual(['title', 'body'])
  })

  test('safe() gives the validated data as a ValidatedInput, and throws as validated() does', async () => {
    const safe = await make({ title: 'Hi', extra: 1 }, { title: 'required' }).safe()
    expect(safe.all()).toEqual({ title: 'Hi' })
    await expect(make({}, { title: 'required' }).safe()).rejects.toMatchObject({ kind: 'Validation' })
  })
})
