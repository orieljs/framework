import { builtinRules, Rule, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) =>
  new ValidatorImpl(data, rules as never, {}, {}, builtinRules).passes()

describe("in and not_in on arrays and objects, as Laravel's validateIn()", () => {
  test('in: an array or an object fails, unless the field is an array: then every item must be listed', async () => {
    expect(await passes({ status: 'draft' }, { status: 'in:draft,publish' })).toBe(true)
    expect(await passes({ status: ['draft'] }, { status: 'in:draft,publish' })).toBe(false)
    expect(await passes({ status: { 0: 'draft' } }, { status: 'in:draft,publish' })).toBe(false)
    expect(await passes({ tags: ['draft', 'publish'] }, { tags: 'array|in:draft,publish' })).toBe(true)
    expect(await passes({ tags: ['draft', 'other'] }, { tags: 'array|in:draft,publish' })).toBe(false)
    expect(await passes({ tags: [['draft']] }, { tags: 'array|in:draft' })).toBe(false)
    expect(await passes({ tags: [1, 2] }, { tags: 'array|in:1,2,3' })).toBe(true)
  })

  test('not_in is the opposite of in, arrays included', async () => {
    expect(await passes({ status: 'guest' }, { status: 'not_in:admin' })).toBe(true)
    expect(await passes({ status: 'admin' }, { status: 'not_in:admin' })).toBe(false)
    expect(await passes({ status: ['admin'] }, { status: 'not_in:admin' })).toBe(true)
    expect(await passes({ tags: ['admin'] }, { tags: 'array|not_in:admin' })).toBe(false)
    expect(await passes({ tags: ['admin', 'guest'] }, { tags: 'array|not_in:admin' })).toBe(true)
  })

  test('Rule.in() does the same', async () => {
    expect(await passes({ status: 'draft' }, { status: [Rule.in(['draft', 'publish'])] })).toBe(true)
    expect(await passes({ status: ['draft'] }, { status: [Rule.in(['draft', 'publish'])] })).toBe(false)
    expect(await passes({ tags: ['draft', 'publish'] }, { tags: ['array', Rule.in(['draft', 'publish'])] })).toBe(true)
    expect(await passes({ tags: ['draft', 'other'] }, { tags: ['array', Rule.in(['draft', 'publish'])] })).toBe(false)
  })
})
