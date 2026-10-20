import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules).passes()
const one = (value: unknown, rule: string) => passes({ field: value }, { field: rule })

const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>) => {
  const validator = new ValidatorImpl(data, rules as never, {}, {}, builtinRules)
  await validator.passes()
  return validator.errors().toObject()
}

describe('list, and array with the keys allowed', () => {
  test('list: an array', async () => {
    expect(await one(['a', 'b'], 'list')).toBe(true)
    expect(await one({ 0: 'a' }, 'list')).toBe(false)
    expect(await one('a', 'list')).toBe(false)
    expect(await errors({ tags: 'a' }, { tags: 'list' })).toEqual({ tags: ['The tags field must be a list.'] })
  })

  test('array:name,email: an object whose keys are all among those named; plain array still a list', async () => {
    expect(await one({ name: 'Ann', email: 'a@b.c' }, 'array:name,email')).toBe(true)
    expect(await one({ name: 'Ann' }, 'array:name,email')).toBe(true)
    expect(await one({ name: 'Ann', admin: true }, 'array:name,email')).toBe(false)
    expect(await one(['Ann'], 'array:name,email')).toBe(false)
    expect(await one(['Ann'], 'array')).toBe(true)
    expect(await one({ name: 'Ann' }, 'array')).toBe(false)
  })

  test('required_array_keys: an object with every key named; in_array_keys: with at least one', async () => {
    expect(await one({ id: 1, name: 'x', extra: true }, 'required_array_keys:id,name')).toBe(true)
    expect(await one({ id: 1 }, 'required_array_keys:id,name')).toBe(false)
    expect(await one({ name: 'x' }, 'in_array_keys:id,name')).toBe(true)
    expect(await one({ other: 'x' }, 'in_array_keys:id,name')).toBe(false)
    expect(await one(['id'], 'in_array_keys:id')).toBe(false)
    expect(await errors({ user: { id: 1 } }, { user: 'required_array_keys:id,name' })).toEqual({ user: ['The user field must contain entries for: id, name.'] })
    expect(await errors({ user: {} }, { user: 'present|in_array_keys:id,name' })).toEqual({
      user: ['The user field must contain at least one of the following keys: id, name.'],
    })
  })
})

describe('contains and doesnt_contain', () => {
  test('every value named must be an item, or none of them', async () => {
    expect(await one(['admin', 'editor'], 'contains:admin')).toBe(true)
    expect(await one(['editor'], 'contains:admin,editor')).toBe(false)
    expect(await one([1, 2], 'contains:1')).toBe(true)
    expect(await one('admin', 'contains:admin')).toBe(false)
    expect(await one(['editor'], 'doesnt_contain:admin,root')).toBe(true)
    expect(await one(['root'], 'doesnt_contain:admin,root')).toBe(false)
    expect(await errors({ roles: ['x'] }, { roles: 'contains:admin' })).toEqual({ roles: ['The roles field is missing a required value.'] })
    expect(await errors({ roles: ['root'] }, { roles: 'doesnt_contain:admin,root' })).toEqual({
      roles: ['The roles field must not contain any of the following: admin, root.'],
    })
  })
})

describe('distinct', () => {
  test('no two items under the wildcard alike; numbers and their text are alike unless strict', async () => {
    expect(await passes({ items: [{ id: 1 }, { id: 2 }] }, { 'items.*.id': 'distinct' })).toBe(true)
    expect(await errors({ items: [{ id: 1 }, { id: 2 }, { id: 1 }] }, { 'items.*.id': 'distinct' })).toEqual({
      'items.0.id': ['The items.0.id field has a duplicate value.'],
      'items.2.id': ['The items.2.id field has a duplicate value.'],
    })
    expect(await passes({ tags: ['1', 1] }, { 'tags.*': 'distinct' })).toBe(false)
    expect(await passes({ tags: ['1', 1] }, { 'tags.*': 'distinct:strict' })).toBe(true)
    expect(await passes({ tags: ['PHP', 'php'] }, { 'tags.*': 'distinct' })).toBe(true)
    expect(await passes({ tags: ['PHP', 'php'] }, { 'tags.*': 'distinct:ignore_case' })).toBe(false)
  })
})

describe('in_array', () => {
  test("the value is one of another field's items", async () => {
    const data = { colors: ['red', 'blue'], favourite: 'blue' }
    expect(await passes(data, { favourite: 'in_array:colors.*' })).toBe(true)
    expect(await passes({ ...data, favourite: 'green' }, { favourite: 'in_array:colors.*' })).toBe(false)
    expect(await passes({ ids: [1, 2], pick: '2' }, { pick: 'in_array:ids.*' })).toBe(true)
    expect(await passes({ items: [{ id: 3 }, { id: 4 }], refs: [4, 3] }, { 'refs.*': 'in_array:items.*.id' })).toBe(true)
    expect(await errors({ ...data, favourite: 'green' }, { favourite: 'in_array:colors.*' })).toEqual({
      favourite: ['The favourite field must exist in colors.*.'],
    })
  })
})

describe('distinct and in_array read each pattern once per pass', () => {
  const values: unknown[] = [true, false, null, 0, '0', '', 'a', 'A', '1', 1, '1.0', ' 1', '1e1', 10, {}, [], [1], 'true']
  // "i>j": the value at i fails against the value at j (PHP's loose ==, one way round, as before the lookup changed).
  const alikePairs = '0>9 0>13 0>14 0>16 1>2 1>3 1>15 2>1 3>1 3>4 4>1 4>3 6>0 7>0 8>0 8>9 8>10 8>11 9>0 9>8 9>10 9>11 10>0 10>8 10>9 10>11 11>0 11>8 11>9 11>10 12>0 12>13 13>0 13>12 14>0 15>1 16>0 17>0'
  const ignoreCasePairs = '0>17 3>4 4>3 6>7 7>6 8>9 9>8 15>5 16>8 16>9'
  const hasError = async (data: Record<string, unknown>, rules: Record<string, unknown>, field: string) => field in (await errors(data, rules))

  test('every pair of values compares as PHP in_array() does', async () => {
    const found: Record<string, string[]> = { distinct: [], strict: [], ignore_case: [], in_array: [] }
    for (const [i, a] of values.entries()) {
      for (const [j, b] of values.entries()) {
        if (i === j) continue
        const pair = `${i}>${j}`
        if (await hasError({ tags: [a, b] }, { 'tags.*': 'distinct' }, 'tags.0')) found.distinct!.push(pair)
        if (await hasError({ tags: [a, b] }, { 'tags.*': 'distinct:strict' }, 'tags.0')) found.strict!.push(pair)
        if (await hasError({ tags: [a, b] }, { 'tags.*': 'distinct:ignore_case' }, 'tags.0')) found.ignore_case!.push(pair)
        // A blank pick skips in_array, so it passes against everything.
        if (a !== '' && !(await hasError({ list: [b], pick: a }, { pick: 'in_array:list.*' }, 'pick'))) found.in_array!.push(pair)
      }
    }
    expect(found).toEqual({ distinct: alikePairs.split(' '), strict: [], ignore_case: ignoreCasePairs.split(' '), in_array: alikePairs.split(' ') })
  })

  test('the same value twice in one row list, an identical object, and a value missing from data', async () => {
    const shared = { a: 1 }
    expect(await passes({ tags: [shared, shared] }, { 'tags.*': 'distinct:strict' })).toBe(false)
    expect(await passes({ tags: ['a', 'b', 'a'] }, { 'tags.*': 'distinct:strict' })).toBe(false)
    expect(await passes({ tags: ['a'] }, { 'tags.*': 'distinct' })).toBe(true)
    expect(await passes({ tags: ['x'] }, { tags: 'distinct' })).toBe(true)
  })

  test('nothing carries over from one validation to the next on the same data', async () => {
    const data = { tags: ['a', 'b'], pick: 'c' }
    expect(await passes(data, { 'tags.*': 'distinct', pick: 'in_array:tags.*' })).toBe(false)
    data.tags[1] = 'a'
    data.tags.push('c')
    expect(await errors(data, { 'tags.*': 'distinct', pick: 'in_array:tags.*' })).toEqual({
      'tags.0': ['The tags.0 field has a duplicate value.'],
      'tags.1': ['The tags.1 field has a duplicate value.'],
    })
  })

  test('3000 rows validate in well under a few seconds', { timeout: 120_000 }, async () => {
    const rows = 3000
    const items = Array.from({ length: rows }, (_, index) => ({ id: index }))
    const refs = Array.from({ length: rows }, (_, index) => String(rows - 1 - index))

    let started = performance.now()
    const distinct = await errors({ items: [...items, { id: 0 }] }, { 'items.*.id': 'distinct' })
    const distinctMs = performance.now() - started
    expect(distinct).toEqual({
      'items.0.id': ['The items.0.id field has a duplicate value.'],
      [`items.${rows}.id`]: [`The items.${rows}.id field has a duplicate value.`],
    })

    started = performance.now()
    const inArray = await errors({ items, refs: [...refs, 'none'] }, { 'refs.*': 'in_array:items.*.id' })
    const inArrayMs = performance.now() - started
    expect(inArray).toEqual({ [`refs.${rows}`]: ['The refs.3000 field must exist in items.*.id.'] })

    expect.soft(distinctMs, 'distinct, ms').toBeLessThan(3000)
    expect.soft(inArrayMs, 'in_array, ms').toBeLessThan(3000)
  })
})
