import type { RuleContext } from '@orieljs/validation'
import { builtinRules } from '@orieljs/validation'
import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { afterEach, describe, expect, test } from 'vitest'
import { FakeDatabase } from './support/FakeDatabase'

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'email', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

function boot(seed: Record<string, Array<Record<string, unknown>>>): FakeDatabase {
  const db = new FakeDatabase(seed)
  const container = new Container()
  container.instance(DatabaseManager, db as never)
  Container.setInstance(container)
  return db
}

afterEach(() => Container.setInstance(undefined))

describe('unique:table,column,except,idColumn', () => {
  test('fails when a matching row already exists', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(
      ctx({ value: 'ann@example.com', parameters: ['users', 'email'] }),
    )
    expect(ok).toBe(false)
  })

  test('passes when no row matches', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(ctx({ value: 'new@example.com', parameters: ['users', 'email'] }))
    expect(ok).toBe(true)
  })

  test('column defaults to the attribute name when omitted', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(ctx({ value: 'ann@example.com', parameters: ['users'] }))
    expect(ok).toBe(false)
  })

  test('a plain dotted attribute is its own column; only wildcard-expanded ones use the last segment', async () => {
    const db = boot({ users: [] })
    await builtinRules.unique!.validate(ctx({ attribute: 'user.email', value: 'a@b.c', parameters: ['users'] }))
    expect(db.wheres[0]![0]).toBe('user.email')
  })

  test('Review Focus #2: except excludes the current record (e.g. saving your own unchanged email)', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(
      ctx({ value: 'ann@example.com', parameters: ['users', 'email', '1', 'id'] }),
    )
    expect(ok).toBe(true)
  })

  test('idColumn defaults to "id"', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(
      ctx({ value: 'ann@example.com', parameters: ['users', 'email', '1'] }),
    )
    expect(ok).toBe(true)
  })

  test('an except of NULL or empty means no except (unique:users,email,NULL,id)', async () => {
    for (const except of ['NULL', '']) {
      const db = boot({ users: [{ id: 1, email: 'ann@example.com' }] })
      const ok = await builtinRules.unique!.validate(
        ctx({ value: 'ann@example.com', parameters: ['users', 'email', except, 'id'] }),
      )
      expect(ok).toBe(false)
      expect(db.wheres).toEqual([['email', '=', 'ann@example.com']])
    }
  })

  test('a wildcard attribute defaults the column to its last non-numeric segment', async () => {
    const db = boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    const ok = await builtinRules.unique!.validate(
      ctx({ attribute: 'items.0.email', expandedFromWildcard: true, value: 'ann@example.com', parameters: ['users'] }),
    )
    expect(ok).toBe(false)
    expect(db.wheres[0]![0]).toBe('email')
  })
})

describe('exists:table,column', () => {
  test('a wildcard attribute defaults the column to its last non-numeric segment', async () => {
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    expect(
      await builtinRules.exists!.validate(ctx({ attribute: 'items.3.email', expandedFromWildcard: true, value: 'ann@example.com', parameters: ['users'] })),
    ).toBe(true)
  })

  test('passes only when a matching row exists', async () => {
    boot({ roles: [{ id: 1, name: 'admin' }] })
    expect(await builtinRules.exists!.validate(ctx({ value: 'admin', parameters: ['roles', 'name'] }))).toBe(true)
    expect(await builtinRules.exists!.validate(ctx({ value: 'ghost', parameters: ['roles', 'name'] }))).toBe(false)
  })

  test('column defaults to the attribute name', async () => {
    boot({ email: [] })
    boot({ users: [{ id: 1, email: 'ann@example.com' }] })
    expect(
      await builtinRules.exists!.validate(ctx({ attribute: 'email', value: 'ann@example.com', parameters: ['users'] })),
    ).toBe(true)
  })
})
