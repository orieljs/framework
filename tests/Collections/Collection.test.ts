import { collect, Collection } from '@orieljs/collections'
import { describe, expect, test } from 'vitest'

type User = { id: number; name: string; role: string; age: number | null }
const users = () =>
  collect<User>([
    { id: 1, name: 'Ann', role: 'admin', age: 30 },
    { id: 2, name: 'Bob', role: 'user', age: null },
    { id: 3, name: 'Cid', role: 'user', age: 20 },
  ])

describe('basics', () => {
  test('make, times, all, count, isEmpty, iteration', () => {
    expect(Collection.make([1, 2]).count()).toBe(2)
    expect(Collection.times(3, (i) => i * 10).all()).toEqual([10, 20, 30])
    expect(collect().isEmpty()).toBe(true)
    expect(collect([1]).isNotEmpty()).toBe(true)
    expect([...collect([1, 2])]).toEqual([1, 2])
  })

  test('all() returns a copy', () => {
    const c = collect([1])
    c.all().push(2)
    expect(c.count()).toBe(1)
  })

  test('toArray converts Arrayable items; JSON uses toJSON of items', () => {
    const model = { toArray: () => ({ id: 1 }), toJSON: () => ({ id: 1, json: true }) }
    expect(collect([model]).toArray()).toEqual([{ id: 1 }])
    expect(JSON.stringify(collect([model]))).toBe('[{"id":1,"json":true}]')
    expect(collect([1]).toJson()).toBe('[1]')
  })
})

describe('transforming', () => {
  test('map / flatMap / filter / reject', () => {
    expect(collect([1, 2]).map((n, i) => n * 10 + i).all()).toEqual([10, 21])
    expect(collect([1, 2]).flatMap((n) => [n, n]).all()).toEqual([1, 1, 2, 2])
    expect(collect([0, 1, '', 'a', null]).filter().all()).toEqual([1, 'a'])
    expect(collect([1, 2, 3]).reject((n) => n > 1).all()).toEqual([1])
  })

  test('each stops when the callback returns false', () => {
    const seen: number[] = []
    collect([1, 2, 3]).each((n) => { seen.push(n); if (n === 2) return false })
    expect(seen).toEqual([1, 2])
  })

  test('reduce / partition / implode / mapWithKeys', () => {
    expect(collect([1, 2, 3]).reduce((sum, n) => sum + n, 0)).toBe(6)
    const [admins, others] = users().partition((u) => u.role === 'admin')
    expect(admins.count()).toBe(1)
    expect(others.count()).toBe(2)
    expect(collect(['a', 'b']).implode(', ')).toBe('a, b')
    expect(users().implode('name', '|')).toBe('Ann|Bob|Cid')
    expect(users().mapWithKeys((u) => [u.name, u.id])).toEqual({ Ann: 1, Bob: 2, Cid: 3 })
  })
})

describe('querying', () => {
  test('first / last with and without predicates and defaults', () => {
    expect(users().first()?.name).toBe('Ann')
    expect(users().first((u) => u.role === 'user')?.name).toBe('Bob')
    expect(users().first((u) => u.age === 99, 'none')).toBe('none')
    expect(users().last()?.name).toBe('Cid')
    expect(collect<number>().first()).toBeUndefined()
  })

  test('where / firstWhere / whereIn / whereNotIn / contains', () => {
    expect(users().where('role', 'user').pluck('id').all()).toEqual([2, 3])
    expect(users().where('age', '>=', 25).pluck('id').all()).toEqual([1])
    expect(users().where('age', '!=', null).count()).toBe(2)
    expect(users().firstWhere('name', 'Cid')?.id).toBe(3)
    expect(users().whereIn('id', [1, 3]).count()).toBe(2)
    expect(users().whereNotIn('id', [1, 3]).count()).toBe(1)
    expect(collect([1, 2]).contains(2)).toBe(true)
    expect(users().contains((u) => u.age === 20)).toBe(true)
    expect(users().contains('name', 'Bob')).toBe(true)
  })

  test('pluck / keyBy / groupBy', () => {
    expect(users().pluck('name').all()).toEqual(['Ann', 'Bob', 'Cid'])
    expect(Object.keys(users().keyBy('name'))).toEqual(['Ann', 'Bob', 'Cid'])
    const grouped = users().groupBy('role')
    expect(Object.keys(grouped)).toEqual(['admin', 'user'])
    expect(grouped.user!.pluck('id').all()).toEqual([2, 3])
    expect(Object.keys(users().groupBy((u) => (u.age ?? 0) > 25 ? 'old' : 'young'))).toEqual(['old', 'young'])
  })

  test('groupBy keeps inherited property names as plain keys', () => {
    const grouped = collect(['constructor', '__proto__', 'constructor']).groupBy((key) => key)
    expect(Object.keys(grouped)).toEqual(['constructor', '__proto__'])
    expect(Object.values(grouped).map((group) => group.all())).toEqual([['constructor', 'constructor'], ['__proto__']])
    expect(Object.hasOwn(grouped, '__proto__')).toBe(true)
  })
})

describe('ordering + slicing', () => {
  test('sortBy is stable, puts nulls last, and supports desc', () => {
    expect(users().sortBy('age').pluck('name').all()).toEqual(['Cid', 'Ann', 'Bob'])
    expect(users().sortByDesc('age').pluck('name').all()).toEqual(['Ann', 'Cid', 'Bob'])
    expect(collect([{ k: 1, n: 'a' }, { k: 1, n: 'b' }]).sortBy('k').pluck('n').all()).toEqual(['a', 'b'])
    expect(collect(['b', 'a']).sortBy((s) => s).all()).toEqual(['a', 'b'])
  })

  test('unique / chunk / take / skip / slice / values', () => {
    expect(collect([1, 1, 2]).unique().all()).toEqual([1, 2])
    expect(users().unique('role').pluck('id').all()).toEqual([1, 2])
    expect(collect([1, 2, 3]).chunk(2).map((c) => c.all()).all()).toEqual([[1, 2], [3]])
    expect(collect([1, 2]).chunk(0).count()).toBe(0)
    expect(collect([1, 2, 3]).take(2).all()).toEqual([1, 2])
    expect(collect([1, 2, 3]).take(-2).all()).toEqual([2, 3])
    expect(collect([1, 2, 3]).skip(1).all()).toEqual([2, 3])
    expect(collect([1, 2, 3, 4]).slice(1, 2).all()).toEqual([2, 3])
    expect(collect([1]).values()).not.toBe(collect([1]))
  })

  test("slice() is PHP's array_slice(): a negative offset or length counts from the end", () => {
    const items = collect([1, 2, 3, 4, 5])
    expect(items.slice(-2, 2).all()).toEqual([4, 5])
    expect(items.slice(1, -1).all()).toEqual([2, 3, 4])
    expect(items.slice(-3, -1).all()).toEqual([3, 4])
    expect(items.slice(-2).all()).toEqual([4, 5])
    expect(items.slice(-9, 2).all()).toEqual([1, 2])
    expect(items.slice(1, -9).all()).toEqual([])
    expect(items.slice(9).all()).toEqual([])
    expect(items.slice(1, 0).all()).toEqual([])
  })
})

describe('aggregates', () => {
  test('sum / avg / min / max, ignoring nulls', () => {
    expect(collect([1, 2, 3]).sum()).toBe(6)
    expect(users().sum('age')).toBe(50)
    expect(users().avg('age')).toBe(25)
    expect(collect<number>().avg()).toBeUndefined()
    expect(users().min('age')).toBe(20)
    expect(users().max((u) => u.id)).toBe(3)
  })
})

describe('fluency', () => {
  test('push mutates; concat does not', () => {
    const c = collect([1])
    expect(c.push(2, 3)).toBe(c)
    expect(c.all()).toEqual([1, 2, 3])
    const d = c.concat([4])
    expect(c.count()).toBe(3)
    expect(d.all()).toEqual([1, 2, 3, 4])
  })

  test('when / pipe / tap', () => {
    expect(collect([1, 2]).when(true, (c) => c.map((n) => n * 2)).all()).toEqual([2, 4])
    expect(collect([1, 2]).when(false, (c) => c.map((n) => n * 2)).all()).toEqual([1, 2])
    expect(collect([1, 2]).pipe((c) => c.count())).toBe(2)
    let seen = 0
    collect([1, 2]).tap((c) => { seen = c.count() })
    expect(seen).toBe(2)
  })
})
