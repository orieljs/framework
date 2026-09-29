import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { builtinRules, Rule, ValidatorImpl } from '@orieljs/validation'
import { afterEach, describe, expect, test } from 'vitest'
import { FakeDatabase } from './support/FakeDatabase'

function boot(seed: Record<string, Array<Record<string, unknown>>>): FakeDatabase {
  const db = new FakeDatabase(seed)
  const container = new Container()
  container.instance(DatabaseManager, db as never)
  Container.setInstance(container)
  return db
}

async function firstError(
  data: Record<string, unknown>,
  rules: Record<string, unknown>,
  messages: Record<string, string> = {},
  attributes: Record<string, string> = {},
): Promise<Record<string, string[]>> {
  const v = new ValidatorImpl(data, rules as never, messages, attributes, builtinRules)
  await v.passes()
  return v.errors().toObject()
}

afterEach(() => Container.setInstance(undefined))

describe('Rule.in', () => {
  test('is a ValidationRule that fails for a value outside the list', async () => {
    const rule = Rule.in(['admin', 'editor'])
    let failure: string | undefined
    await rule.validate('role', 'guest', (m) => { failure = m }, {})
    expect(failure).toMatch(/role/)

    failure = undefined
    await rule.validate('role', 'admin', (m) => { failure = m }, {})
    expect(failure).toBeUndefined()
  })
})

describe('Rule.unique', () => {
  test('fails on a collision, and .ignore(id) excludes the current record (Review Focus #2)', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })

    let failure: string | undefined
    await Rule.unique('users', 'email').validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeDefined()

    failure = undefined
    await Rule.unique('users', 'email').ignore(7).validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeUndefined()
  })

  test('column defaults to the attribute name', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    let failure: string | undefined
    await Rule.unique('users').validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeDefined()
  })

  test('B27: .ignore(model) binds the model\'s key, not the model object', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    const user = { getKey: () => 7, getKeyName: () => 'id' }

    let failure: string | undefined
    await Rule.unique('users', 'email').ignore(user).validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeUndefined()
  })

  test('B27: .ignore(model, idColumn) still lets the caller override the key column', async () => {
    boot({ users: [{ uuid: 'u-7', email: 'ann@example.com' }] })
    const user = { getKey: () => 'u-7', getKeyName: () => 'id' }

    let failure: string | undefined
    await Rule.unique('users', 'email')
      .ignore(user, 'uuid')
      .validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeUndefined()
  })
})

describe('Rule.exists', () => {
  test('fails when nothing matches, passes when something does', async () => {
    boot({ roles: [{ id: 1, name: 'admin' }] })
    let failure: string | undefined
    await Rule.exists('roles', 'name').validate('role', 'ghost', (m) => { failure = m }, {})
    expect(failure).toBeDefined()

    failure = undefined
    await Rule.exists('roles', 'name').validate('role', 'admin', (m) => { failure = m }, {})
    expect(failure).toBeUndefined()
  })
})

describe('rule objects use the same message and attribute lookup as string rules', () => {
  test('Rule.unique: a "field.unique" custom message and a custom attribute apply', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    const rules = { email: [Rule.unique('users', 'email')] }
    expect(await firstError({ email: 'ann@example.com' }, rules, { 'email.unique': 'That email is taken.' })).toEqual({
      email: ['That email is taken.'],
    })
    expect(await firstError({ email: 'ann@example.com' }, rules, {}, { email: 'work email' })).toEqual({
      email: ['The work email has already been taken.'],
    })
  })

  test('Rule.unique: a rule-level "unique" message and a wildcard-pattern message apply', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    expect(await firstError({ email: 'ann@example.com' }, { email: [Rule.unique('users')] }, { unique: 'Taken.' })).toEqual({
      email: ['Taken.'],
    })
    const rows = { items: [{ email: 'ann@example.com' }] }
    expect(
      await firstError(rows, { 'items.*.email': [Rule.unique('users')] }, { 'items.*.email.unique': 'Row taken.' }),
    ).toEqual({ 'items.0.email': ['Row taken.'] })
  })

  test('Rule.in: a custom message and a custom attribute apply', async () => {
    const rules = { role: [Rule.in(['admin', 'editor'])] }
    expect(await firstError({ role: 'guest' }, rules, { 'role.in': 'Pick a real role.' })).toEqual({
      role: ['Pick a real role.'],
    })
    expect(await firstError({ role: 'guest' }, rules, {}, { role: 'account role' })).toEqual({
      role: ['The selected account role is invalid.'],
    })
  })

  test('Rule.exists: a custom attribute applies', async () => {
    boot({ roles: [{ id: 1, name: 'admin' }] })
    expect(await firstError({ role: 'ghost' }, { role: [Rule.exists('roles', 'name')] }, {}, { role: 'job title' })).toEqual({
      role: ['The selected job title is invalid.'],
    })
  })
})

describe('Rule.unique minors', () => {
  test('an object with getKey() but no getKeyName() is not treated as a model', async () => {
    boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    const notAModel = { getKey: () => 7 }
    let failure: string | undefined
    await Rule.unique('users', 'email').ignore(notAModel).validate('email', 'ann@example.com', (m) => { failure = m }, {})
    expect(failure).toBeDefined()
  })

  test('.ignore(null) means no except', async () => {
    const db = boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    await Rule.unique('users', 'email').ignore(null).validate('email', 'ann@example.com', () => {}, {})
    expect(db.wheres).toEqual([['email', '=', 'ann@example.com']])
  })

  test('a wildcard attribute defaults the column to its last non-numeric segment', async () => {
    const db = boot({ users: [{ id: 7, email: 'ann@example.com' }] })
    let failure: string | undefined
    await Rule.unique('users').validate('items.0.email', 'ann@example.com', (m) => { failure = m }, {}, true)
    expect(failure).toBeDefined()
    expect(db.wheres[0]![0]).toBe('email')
  })
})
