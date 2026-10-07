import { AuthFactory, Hasher, type Authenticatable, type Guard } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { PasswordRule, Rule, ValidationErrorImpl, ValidationException, ValidationFactoryImpl } from '@orieljs/validation'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => {
  PasswordRule.defaults(null)
  Container.setInstance(undefined)
})

const validate = async (data: Record<string, unknown>, rules: Record<string, string | ReadonlyArray<string | object>>) => {
  const validator = new ValidationFactoryImpl().make(data, rules as never)
  await validator.passes()
  return validator.errors().toObject()
}

describe('lowercase and uppercase', () => {
  test("fail unless the whole value is already in that case (Laravel's messages)", async () => {
    expect(await validate({ email: 'ann@example.com', code: 'ABC' }, { email: 'lowercase', code: 'uppercase' })).toEqual({})
    expect(await validate({ email: 'Ann@Example.com', code: 'AbC' }, { email: 'lowercase', code: 'uppercase' })).toEqual({
      email: ['The email field must be lowercase.'],
      code: ['The code field must be uppercase.'],
    })
  })
})

describe('current_password', () => {
  function signIn(user: Authenticatable | undefined, guards: string[] = []) {
    const container = new Container()
    const guard = { guest: async () => user === undefined, user: async () => user } as unknown as Guard
    container.instance(AuthFactory, { guard: (name?: string) => (guards.push(name ?? 'default'), guard) } as unknown as AuthFactory)
    container.instance(Hasher, { check: async (plain: string, hashed: string) => hashed === `hashed:${plain}` } as unknown as Hasher)
    Container.setInstance(container)
  }
  const ann = { getAuthPassword: () => 'hashed:secret' } as unknown as Authenticatable

  test("passes for the signed-in user's password and fails with 'The password is incorrect.' otherwise", async () => {
    signIn(ann)
    expect(await validate({ current_password: 'secret' }, { current_password: 'required|current_password' })).toEqual({})
    expect(await validate({ current_password: 'wrong' }, { current_password: 'required|current_password' })).toEqual({
      current_password: ['The password is incorrect.'],
    })
  })

  test('fails for a guest, and checks the guard named as its parameter', async () => {
    const guards: string[] = []
    signIn(undefined, guards)
    expect(await validate({ password: 'secret' }, { password: 'current_password:admin' })).toEqual({ password: ['The password is incorrect.'] })
    expect(guards).toEqual(['admin'])
  })
})

describe('Rule.password()', () => {
  test('defaults to Laravel\'s Password::defaults(): a string of at least 8 characters', async () => {
    const rules = { password: ['required', Rule.password()] }
    expect(await validate({ password: 'password' }, rules)).toEqual({})
    expect(await validate({ password: 'short' }, rules)).toEqual({ password: ['The password field must be at least 8 characters.'] })
    expect(await validate({ password: 12345678 }, rules)).toEqual({ password: ['The password field must be a string.'] })
  })

  test('letters, mixedCase, numbers, symbols and max add their own messages, every failure reported', async () => {
    const rule = PasswordRule.min(10).max(12).letters().mixedCase().numbers().symbols()
    expect(await validate({ password: 'Abcdef1234!' }, { password: [rule] })).toEqual({})
    expect(await validate({ password: '12345' }, { password: [rule] })).toEqual({
      password: [
        'The password field must be at least 10 characters.',
        'The password field must contain at least one uppercase and one lowercase letter.',
        'The password field must contain at least one letter.',
        'The password field must contain at least one symbol.',
      ],
    })
    expect(await validate({ password: 'abcdefghijklmnop' }, { password: [rule] })).toEqual({
      password: [
        'The password field must not be greater than 12 characters.',
        'The password field must contain at least one uppercase and one lowercase letter.',
        'The password field must contain at least one symbol.',
        'The password field must contain at least one number.',
      ],
    })
  })

  test('PasswordRule.defaults() sets what Rule.password() returns (a fresh copy each time)', async () => {
    PasswordRule.defaults(() => PasswordRule.min(12).numbers())
    expect(await validate({ password: 'abcdefghijk1' }, { password: [Rule.password()] })).toEqual({})
    expect(await validate({ password: 'abcdefghijkl' }, { password: [Rule.password()] })).toEqual({
      password: ['The password field must contain at least one number.'],
    })
    expect(Rule.password()).not.toBe(Rule.password())
  })
})

describe('ValidationException.withMessages()', () => {
  test("is a 422 validation error from Laravel-style messages (a string or a list per field)", () => {
    const error = ValidationException.withMessages({ email: 'These credentials do not match our records.', password: ['a', 'b'] })
    expect(error).toBeInstanceOf(ValidationErrorImpl)
    expect([error.kind, error.status, error.errorBag]).toEqual(['Validation', 422, 'default'])
    expect(error.errors).toEqual({ email: ['These credentials do not match our records.'], password: ['a', 'b'] })
    expect(error.message).toBe('These credentials do not match our records. (and 2 more errors)')
  })
})
