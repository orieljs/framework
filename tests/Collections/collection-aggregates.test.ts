import { collect, Collection } from '@orieljs/collections'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => vi.restoreAllMocks())

describe('aggregates', () => {
  test('median / mode / average', () => {
    const foo = collect([{ foo: 10 }, { foo: 10 }, { foo: 20 }, { foo: 40 }])
    expect(foo.median('foo')).toBe(15)
    expect(collect([1, 1, 2, 4]).median()).toBe(1.5)
    expect(collect([3, null, 1, 2]).median()).toBe(2)
    expect(collect<number>([]).median()).toBeUndefined()
    expect(foo.mode('foo')).toEqual([10])
    expect(collect([1, 1, 2, 4]).mode()).toEqual([1])
    expect(collect([1, 1, 2, 2]).mode()).toEqual([1, 2])
    expect(collect([2, 2, 1, 1]).mode()).toEqual([2, 1])
    expect(collect([]).mode()).toBeUndefined()
    expect(foo.average('foo')).toBe(20)
    expect(collect([1, 1, 2, 4]).average()).toBe(2)
  })

  test('percentage', () => {
    const numbers = collect([1, 1, 2, 2, 2, 3])
    expect(numbers.percentage((value) => value === 1)).toBe(33.33)
    expect(numbers.percentage((value) => value === 1, 3)).toBe(33.333)
    expect(collect([1, 2]).percentage((value) => value > 0)).toBe(100)
    expect(collect<number>([]).percentage((value) => value > 0)).toBeUndefined()
  })
})

describe('grouping', () => {
  test('countBy: by value, key or callback', () => {
    expect(collect([1, 2, 2, 2, 3]).countBy()).toEqual({ 1: 1, 2: 3, 3: 1 })
    const emails = collect(['alice@gmail.com', 'bob@yahoo.com', 'carlos@gmail.com'])
    expect(emails.countBy((email) => email.slice(email.indexOf('@') + 1))).toEqual({ 'gmail.com': 2, 'yahoo.com': 1 })
    expect(collect([{ role: 'a' }, { role: 'b' }, { role: 'a' }]).countBy('role')).toEqual({ a: 2, b: 1 })
  })

  test('mapToGroups / mapToDictionary', () => {
    const people = collect([
      { name: 'John Doe', department: 'Sales' },
      { name: 'Jane Doe', department: 'Sales' },
      { name: 'Johnny Doe', department: 'Marketing' },
    ])
    const groups = people.mapToGroups((item) => [item.department, item.name])
    expect(Object.keys(groups)).toEqual(['Sales', 'Marketing'])
    expect(groups.Sales).toBeInstanceOf(Collection)
    expect(groups.Sales!.all()).toEqual(['John Doe', 'Jane Doe'])
    expect(people.mapToDictionary((item, index) => [item.department, index])).toEqual({ Sales: [0, 1], Marketing: [2] })
  })

  test('countBy keeps inherited property names as plain keys', () => {
    const counts = collect(['constructor', 'toString', '__proto__', 'a', 'constructor']).countBy()
    expect(Object.keys(counts)).toEqual(['constructor', 'toString', '__proto__', 'a'])
    expect(Object.values(counts)).toEqual([2, 1, 1, 1])
    expect(Object.hasOwn(counts, '__proto__')).toBe(true)
  })

  test('mapToDictionary / mapToGroups keep inherited property names as plain keys', () => {
    const keys = collect(['constructor', '__proto__', 'constructor'])
    const dictionary = keys.mapToDictionary((key, index) => [key, index])
    expect(Object.keys(dictionary)).toEqual(['constructor', '__proto__'])
    expect(Object.values(dictionary)).toEqual([[0, 2], [1]])
    expect(Object.hasOwn(dictionary, '__proto__')).toBe(true)
    const groups = keys.mapToGroups((key, index) => [key, index])
    expect(Object.keys(groups)).toEqual(['constructor', '__proto__'])
    expect(Object.values(groups).map((group) => group.all())).toEqual([[0, 2], [1]])
    expect(Object.hasOwn(groups, '__proto__')).toBe(true)
  })
})

describe('mapping helpers', () => {
  test('mapInto calls the class with each item and its index', () => {
    class Currency {
      constructor(readonly code: string, readonly position: number) {}
    }
    const currencies = collect(['USD', 'EUR', 'GBP']).mapInto(Currency)
    expect(currencies.first()).toBeInstanceOf(Currency)
    expect(currencies.map((currency) => `${currency.position}:${currency.code}`).all()).toEqual(['0:USD', '1:EUR', '2:GBP'])
  })

  test('mapSpread / eachSpread pass the nested items as arguments, then the index', () => {
    const sums = collect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).chunk(2).mapSpread((even, odd) => even + odd)
    expect(sums.all()).toEqual([1, 5, 9, 13, 17])
    const seen: string[] = []
    collect<[string, number]>([['John Doe', 35], ['Jane Doe', 33], ['Jim Doe', 30]]).eachSpread((name, age, index) => {
      seen.push(`${index}:${name}:${age}`)
      if (index === 1) return false
    })
    expect(seen).toEqual(['0:John Doe:35', '1:Jane Doe:33'])
  })

  test('reduceSpread carries several values; the reducer must return an array', () => {
    const images = collect([{ credits: 3 }, { credits: 5 }, { credits: 2 }])
    const [remaining, batch] = images.reduceSpread((credits, chosen, image) => {
      if (credits >= image.credits) return [credits - image.credits, chosen.concat([image])]
      return [credits, chosen]
    }, 6, collect<{ credits: number }>())
    expect(remaining).toBe(1)
    expect(batch.all()).toEqual([{ credits: 3 }, { credits: 2 }])
    expect(() => collect([1]).reduceSpread(() => 5 as unknown as [number], 0)).toThrow(
      "Collection::reduceSpread expects reducer to return an array, but got a 'number' instead.",
    )
  })

  test('join, and implode with a callback', () => {
    expect(collect(['a', 'b', 'c']).join(', ')).toBe('a, b, c')
    expect(collect(['a', 'b', 'c']).join(', ', ', and ')).toBe('a, b, and c')
    expect(collect(['a', 'b']).join(', ', ' and ')).toBe('a and b')
    expect(collect(['a']).join(', ', ' and ')).toBe('a')
    expect(collect([]).join(', ', ' and ')).toBe('')
    const products = collect([{ product: 'Desk' }, { product: 'Chair' }])
    expect(products.implode((item) => item.product.toUpperCase(), ', ')).toBe('DESK, CHAIR')
  })
})

describe('flow', () => {
  test('pipeInto / pipeThrough', () => {
    class ResourceCollection {
      constructor(readonly collection: Collection<number>) {}
    }
    const numbers = collect([1, 2, 3])
    const resource = numbers.pipeInto(ResourceCollection)
    expect(resource.collection).toBe(numbers)
    expect(numbers.pipeThrough([(items) => items.merge([4, 5]), (items) => items.sum()])).toBe(15)
  })

  test('when / unless: the value (or a function of the collection), a callback and a default', () => {
    expect(collect([1, 2, 3]).when(true, (items) => items.push(4)).all()).toEqual([1, 2, 3, 4])
    expect(collect([1, 2, 3]).when(false, (items) => items.push(4), (items) => items.push(5)).all()).toEqual([1, 2, 3, 5])
    expect(collect([1, 2, 3]).when((items) => items.count() > 2, (items, value) => items.push(Number(value))).all()).toEqual([1, 2, 3, 1])
    const same = collect([1])
    expect(same.when(true, () => undefined)).toBe(same)
    expect(collect([1, 2, 3]).unless(true, (items) => items.push(4)).all()).toEqual([1, 2, 3])
    expect(collect([1, 2, 3]).unless(true, (items) => items.push(4), (items) => items.push(5)).all()).toEqual([1, 2, 3, 5])
    expect(collect([1, 2, 3]).unless(0, (items, value) => items.push(value)).all()).toEqual([1, 2, 3, 0])
  })

  test('whenEmpty / whenNotEmpty / unlessEmpty / unlessNotEmpty', () => {
    expect(collect(['Michael', 'Tom']).whenEmpty((items) => items.push('Adam')).all()).toEqual(['Michael', 'Tom'])
    expect(collect<string>().whenEmpty((items) => items.push('Adam')).all()).toEqual(['Adam'])
    expect(collect(['Michael']).whenEmpty((items) => items.push('Adam'), (items) => items.push('Taylor')).all()).toEqual(['Michael', 'Taylor'])
    expect(collect(['michael', 'tom']).whenNotEmpty((items) => items.push('adam')).all()).toEqual(['michael', 'tom', 'adam'])
    expect(collect<string>().whenNotEmpty((items) => items.push('adam'), (items) => items.push('taylor')).all()).toEqual(['taylor'])
    expect(collect(['a']).unlessEmpty((items) => items.push('b')).all()).toEqual(['a', 'b'])
    expect(collect<string>().unlessNotEmpty((items) => items.push('b')).all()).toEqual(['b'])
  })

  test('ensure: classes or type names, with Laravel’s message', () => {
    class User {}
    class Customer {}
    const people = collect<unknown>([new User(), new Customer()])
    expect(people.ensure([User, Customer])).toBe(people)
    expect(() => people.ensure(User)).toThrow("Collection should only include [User] items, but 'Customer' found at position 1.")
    expect(collect([1, 2]).ensure('number').count()).toBe(2)
    expect(() => collect<unknown>([1, 'a']).ensure(['number', 'null'])).toThrow("Collection should only include [number, null] items, but 'string' found at position 1.")
    expect(() => collect<unknown>([[1]]).ensure('object')).toThrow("Collection should only include [object] items, but 'array' found at position 0.")
    expect(collect<unknown>([null, [1]]).ensure(['null', 'array']).count()).toBe(2)
  })

  test('dump / toPrettyJson', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const items = collect([1, 2])
    expect(items.dump('label')).toBe(items)
    expect(log).toHaveBeenCalledWith([1, 2], 'label')
    expect(collect([{ a: 1 }]).toPrettyJson()).toBe('[\n    {\n        "a": 1\n    }\n]')
  })
})
