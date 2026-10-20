import { collect, Collection, LazyCollection } from '@orieljs/collections'
import { describe, expect, test } from 'vitest'

class Tagged<T> extends Collection<T> {}

describe('sorting', () => {
  test('sort / sortDesc, with or without a comparator', () => {
    expect(collect([5, 3, 1, 2, 4]).sort().all()).toEqual([1, 2, 3, 4, 5])
    expect(collect(['b', 'c', 'a']).sort().all()).toEqual(['a', 'b', 'c'])
    expect(collect([5, 3, 1, 2, 4]).sort((a, b) => b - a).all()).toEqual([5, 4, 3, 2, 1])
    expect(collect([5, 3, 1, 2, 4]).sortDesc().all()).toEqual([5, 4, 3, 2, 1])
    const items = collect([2, 1])
    items.sort()
    expect(items.all()).toEqual([2, 1])
  })

  test('sortBy several columns, as pairs, keys or comparators', () => {
    const people = collect([
      { name: 'Taylor Otwell', age: 34 },
      { name: 'Abigail Otwell', age: 30 },
      { name: 'Taylor Otwell', age: 36 },
      { name: 'Abigail Otwell', age: 32 },
    ])
    const expected = [['Abigail Otwell', 32], ['Abigail Otwell', 30], ['Taylor Otwell', 36], ['Taylor Otwell', 34]]
    const rows = (sorted: typeof people) => sorted.map((person) => [person.name, person.age]).all()
    expect(rows(people.sortBy([['name', 'asc'], ['age', 'desc']]))).toEqual(expected)
    expect(rows(people.sortBy([(a, b) => a.name.localeCompare(b.name), (a, b) => b.age - a.age]))).toEqual(expected)
    expect(rows(people.sortBy(['name', ['age', 'desc']]))).toEqual(expected)
  })

  test('reverse / shuffle / random', () => {
    expect(collect(['a', 'b', 'c', 'd', 'e']).reverse().all()).toEqual(['e', 'd', 'c', 'b', 'a'])
    const numbers = collect([1, 2, 3, 4, 5])
    expect(numbers.shuffle().sort().all()).toEqual([1, 2, 3, 4, 5])
    expect(numbers.all()).toContain(numbers.random())
    const three = numbers.random(3)
    expect(three.count()).toBe(3)
    expect(three.unique().count()).toBe(3)
    expect(three.all()).toEqual([...three.all()].sort())
    expect(numbers.random((items) => items.count() - 1).count()).toBe(4)
    expect(numbers.random(0).count()).toBe(0)
    expect(() => numbers.random(6)).toThrow('You requested 6 items, but there are only 5 items available.')
    expect(() => collect([]).random()).toThrow('You requested 1 items, but there are only 0 items available.')
  })
})

describe('slicing', () => {
  test('nth / pad / forPage', () => {
    const letters = collect(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(letters.nth(4).all()).toEqual(['a', 'e'])
    expect(letters.nth(4, 1).all()).toEqual(['b', 'f'])
    expect(collect(['A', 'B', 'C']).pad(5, 0).all()).toEqual(['A', 'B', 'C', 0, 0])
    expect(collect(['A', 'B', 'C']).pad(-5, 0).all()).toEqual([0, 0, 'A', 'B', 'C'])
    expect(collect(['A', 'B', 'C']).pad(2, 0).all()).toEqual(['A', 'B', 'C'])
    expect(collect([1, 2, 3, 4, 5, 6, 7, 8, 9]).forPage(2, 3).all()).toEqual([4, 5, 6])
    expect(collect([1, 2]).forPage(0, 3).all()).toEqual([1, 2])
  })

  test('split / splitIn / sliding / chunkWhile', () => {
    const groups = (items: Collection<Collection<unknown>>) => items.map((group) => group.all()).all()
    expect(groups(collect([1, 2, 3, 4, 5]).split(3))).toEqual([[1, 2], [3, 4], [5]])
    expect(groups(collect([1, 2]).split(3))).toEqual([[1], [2]])
    expect(collect([]).split(3).count()).toBe(0)
    expect(groups(collect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).splitIn(3))).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10]])
    expect(groups(collect([1, 2, 3, 4, 5]).sliding(2))).toEqual([[1, 2], [2, 3], [3, 4], [4, 5]])
    expect(groups(collect([1, 2, 3, 4, 5]).sliding(3, 2))).toEqual([[1, 2, 3], [3, 4, 5]])
    expect(collect([1]).sliding(2).count()).toBe(0)
    const runs = collect([...'AABBCCCD']).chunkWhile((value, _index, chunk) => value === chunk.last())
    expect(groups(runs)).toEqual([['A', 'A'], ['B', 'B'], ['C', 'C', 'C'], ['D']])
    expect(new Tagged([1, 2]).split(2).first()).toBeInstanceOf(Tagged)
  })

  test('takeUntil / takeWhile / skipUntil / skipWhile', () => {
    const numbers = collect([1, 2, 3, 4])
    expect(numbers.takeUntil((item) => item >= 3).all()).toEqual([1, 2])
    expect(numbers.takeUntil(3).all()).toEqual([1, 2])
    expect(numbers.takeWhile((item) => item < 3).all()).toEqual([1, 2])
    expect(numbers.skipUntil((item) => item >= 3).all()).toEqual([3, 4])
    expect(numbers.skipUntil(3).all()).toEqual([3, 4])
    expect(numbers.skipWhile((item) => item <= 3).all()).toEqual([4])
    expect(numbers.skipWhile(1).all()).toEqual([2, 3, 4])
  })

  test('only / except / keys, by index', () => {
    const letters = collect(['a', 'b', 'c'])
    expect(letters.only(0, 2).all()).toEqual(['a', 'c'])
    expect(letters.only([2, 0]).all()).toEqual(['a', 'c'])
    expect(letters.except([1]).all()).toEqual(['a', 'c'])
    expect(letters.keys().all()).toEqual([0, 1, 2])
  })
})

describe('changing the collection in place', () => {
  test('pop / shift: an item, or a collection when given a count', () => {
    const numbers = collect([1, 2, 3, 4, 5])
    expect(numbers.pop()).toBe(5)
    expect(numbers.all()).toEqual([1, 2, 3, 4])
    expect(numbers.pop(3).all()).toEqual([4, 3, 2])
    expect(numbers.all()).toEqual([1])
    expect(collect().pop()).toBeUndefined()
    expect(collect([1]).pop(0).count()).toBe(0)
    const more = collect([1, 2, 3, 4, 5])
    expect(more.shift()).toBe(1)
    expect(more.shift(3).all()).toEqual([2, 3, 4])
    expect(more.all()).toEqual([5])
    expect(collect().shift()).toBeUndefined()
    expect(() => collect([1]).shift(-1)).toThrow('Number of shifted items may not be less than zero.')
  })

  test('push / add / prepend / unshift / put / pull / forget', () => {
    const items = collect([1, 2, 3])
    expect(items.prepend(0)).toBe(items)
    expect(items.unshift(-2, -1).all()).toEqual([-2, -1, 0, 1, 2, 3])
    expect(items.add(4).all()).toEqual([-2, -1, 0, 1, 2, 3, 4])
    const letters = collect(['a', 'b', 'c'])
    expect(letters.put(1, 'B').all()).toEqual(['a', 'B', 'c'])
    expect(letters.put(3, 'd').all()).toEqual(['a', 'B', 'c', 'd'])
    expect(() => letters.put(-1, 'x')).toThrow(RangeError)
    expect(letters.pull(1)).toBe('B')
    expect(letters.all()).toEqual(['a', 'c', 'd'])
    expect(letters.pull(9, 'none')).toBe('none')
    expect(letters.forget(0, 2).all()).toEqual(['c'])
    expect(collect(['a', 'b', 'c']).forget([2, 9]).all()).toEqual(['a', 'b'])
  })

  test('splice: remove, and optionally replace', () => {
    const a = collect([1, 2, 3, 4, 5])
    expect(a.splice(2).all()).toEqual([3, 4, 5])
    expect(a.all()).toEqual([1, 2])
    const b = collect([1, 2, 3, 4, 5])
    expect(b.splice(2, 1).all()).toEqual([3])
    expect(b.all()).toEqual([1, 2, 4, 5])
    const c = collect([1, 2, 3, 4, 5])
    expect(c.splice(2, 1, [10, 11]).all()).toEqual([3])
    expect(c.all()).toEqual([1, 2, 10, 11, 4, 5])
    const d = collect([1, 2, 3, 4, 5])
    expect(d.splice(1, -1).all()).toEqual([2, 3, 4])
    expect(d.all()).toEqual([1, 5])
    expect(new Tagged([1, 2]).splice(0, 1)).toBeInstanceOf(Tagged)
  })

  test('transform maps in place; replace does not', () => {
    const numbers = collect([1, 2, 3, 4, 5])
    const doubled = numbers.transform((item) => item * 2)
    expect(doubled).toBe(numbers)
    expect(numbers.all()).toEqual([2, 4, 6, 8, 10])
    const names = collect(['Taylor', 'Abigail', 'James'])
    expect(names.replace({ 1: 'Victoria', 3: 'Finn' }).all()).toEqual(['Taylor', 'Victoria', 'James', 'Finn'])
    expect(names.replace(['Ann']).all()).toEqual(['Ann', 'Abigail', 'James'])
    expect(names.all()).toEqual(['Taylor', 'Abigail', 'James'])
  })

  test('replace() refuses a negative or fractional index, as put() does', () => {
    const names = collect(['Taylor', 'Abigail'])
    expect(() => names.replace({ [-1]: 'Ann' })).toThrow(new RangeError('Invalid collection index [-1].'))
    expect(() => names.replace({ 1.5: 'Ann' })).toThrow(new RangeError('Invalid collection index [1.5].'))
    expect(names.all()).toEqual(['Taylor', 'Abigail'])
  })
})

describe('building collections', () => {
  test('collapse / flatten', () => {
    expect(collect([[1, 2, 3], [4, 5, 6], [7, 8, 9]]).collapse().all()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(collect<number[] | Collection<number>>([[1], collect([2])]).collapse().all()).toEqual([1, 2])
    expect((collect<unknown>([[1], 3]) as Collection<number[]>).collapse().all()).toEqual([1])
    expect(collect<unknown>(['taylor', ['php', ['javascript', collect(['ts'])]]]).flatten().all()).toEqual(['taylor', 'php', 'javascript', 'ts'])
    const products = collect([[{ name: 'iPhone 6S' }], [{ name: 'Galaxy S7' }]])
    expect(products.flatten(1).all()).toEqual([{ name: 'iPhone 6S' }, { name: 'Galaxy S7' }])
    expect(collect([[1, [2, [3]]]]).flatten(2).all()).toEqual([1, 2, [3]])
  })

  test('crossJoin / zip / combine / flip', () => {
    expect(collect([1, 2]).crossJoin(['a', 'b']).all()).toEqual([[1, 'a'], [1, 'b'], [2, 'a'], [2, 'b']])
    expect(collect([1, 2]).crossJoin(['a', 'b'], ['I', 'II']).count()).toBe(8)
    expect(collect([1, 2]).crossJoin(['a', 'b'], ['I', 'II']).first()).toEqual([1, 'a', 'I'])
    const zipped = collect(['Chair', 'Desk']).zip([100, 200])
    expect(zipped.map((pair) => pair.all()).all()).toEqual([['Chair', 100], ['Desk', 200]])
    expect(collect([1]).zip([2, 3]).map((pair) => pair.all()).all()).toEqual([[1, 2], [undefined, 3]])
    expect(collect(['name', 'age']).combine(['George', 29])).toEqual({ name: 'George', age: 29 })
    expect(() => collect(['name']).combine([1, 2])).toThrow(RangeError)
    expect(collect(['taylor', 'laravel']).flip()).toEqual({ taylor: 0, laravel: 1 })
  })

  test('merge / multiply / select', () => {
    expect(collect(['Desk', 'Chair']).merge(['Bookcase', 'Door']).all()).toEqual(['Desk', 'Chair', 'Bookcase', 'Door'])
    const users = collect([{ name: 'User #1', email: 'user1@example.com' }, { name: 'User #2', email: 'user2@example.com' }])
    expect(users.multiply(3).count()).toBe(6)
    expect(users.multiply(3).get(2)).toEqual({ name: 'User #1', email: 'user1@example.com' })
    const people = collect<{ name: string; role: string; status: string; nickname?: string }>([
      { name: 'Taylor Otwell', role: 'Developer', status: 'active' },
      { name: 'Victoria Faith', role: 'Researcher', status: 'active', nickname: 'Vic' },
    ])
    expect(people.select(['name', 'role']).all()).toEqual([
      { name: 'Taylor Otwell', role: 'Developer' },
      { name: 'Victoria Faith', role: 'Researcher' },
    ])
    expect(people.select('name', 'nickname').all()).toEqual([{ name: 'Taylor Otwell' }, { name: 'Victoria Faith', nickname: 'Vic' }])
  })

  test('select reads properties a proxy serves from its get trap, as a model does', () => {
    const attributes: Record<string, unknown> = { name: 'Taylor Otwell', email: 'taylor@example.com' }
    const user = new Proxy({} as { name: string; email: string; nickname?: string }, {
      get: (target, key, receiver) =>
        typeof key === 'symbol' || key in target ? Reflect.get(target, key, receiver) : attributes[key],
    })
    const selected = collect([user]).select('name', 'email', 'nickname')
    expect(selected.all()).toEqual([{ name: 'Taylor Otwell', email: 'taylor@example.com' }])
    expect(selected.map((item) => Object.keys(item)).all()).toEqual([['name', 'email']])
    const sparse = collect<{ a?: number; b?: number }>([{ a: undefined }])
    expect(sparse.select('a', 'b').map((item) => Object.keys(item)).all()).toEqual([['a']])
  })

  test('the statics: range / wrap / unwrap / empty / fromJson', () => {
    expect(Collection.range(3, 6).all()).toEqual([3, 4, 5, 6])
    expect(Collection.range(6, 3).all()).toEqual([6, 5, 4, 3])
    expect(Collection.range(0, 10, 5).all()).toEqual([0, 5, 10])
    expect(Collection.range(0, 1, 0.5).all()).toEqual([0, 0.5, 1])
    expect(() => Collection.range(0, 1, 0)).toThrow(RangeError)
    expect(Collection.wrap('John Doe').all()).toEqual(['John Doe'])
    expect(Collection.wrap(['John Doe']).all()).toEqual(['John Doe'])
    expect(Collection.wrap(collect(['John Doe'])).all()).toEqual(['John Doe'])
    expect(Collection.wrap(null).all()).toEqual([])
    expect(Collection.unwrap(collect(['John Doe']))).toEqual(['John Doe'])
    expect(Collection.unwrap(['John Doe'])).toEqual(['John Doe'])
    expect(Collection.unwrap('John Doe')).toBe('John Doe')
    expect(Collection.empty().count()).toBe(0)
    expect(Collection.fromJson('[1, 2]').all()).toEqual([1, 2])
    expect(Collection.fromJson('{"a": 1}').all()).toEqual([{ a: 1 }])
    expect(Collection.fromJson('null').all()).toEqual([])
  })

  test('lazy / collect', async () => {
    const lazy = collect([1, 2, 3]).lazy()
    expect(lazy).toBeInstanceOf(LazyCollection)
    expect((await lazy.map((n) => n * 2).collect()).all()).toEqual([2, 4, 6])
    const tagged = new Tagged([1])
    expect(tagged.collect()).not.toBeInstanceOf(Tagged)
    expect(tagged.collect().all()).toEqual([1])
  })

  test('lazy reads the items as they were when it was called', async () => {
    const items = collect([1, 2, 3])
    const lazy = items.lazy()
    items.push(4)
    items.shift()
    expect(items.all()).toEqual([2, 3, 4])
    expect((await lazy.collect()).all()).toEqual([1, 2, 3])
  })
})
