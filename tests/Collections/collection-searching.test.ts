import { collect, Collection, ItemNotFoundError, MultipleItemsFoundError } from '@orieljs/collections'
import { describe, expect, test } from 'vitest'

type Product = { name: string; price: number | null; stock?: number; category: string }
const products = () =>
  collect<Product>([
    { name: 'Desk', price: 200, stock: 4, category: 'furniture' },
    { name: 'Chair', price: 100, stock: 0, category: 'furniture' },
    { name: 'Pen', price: null, category: 'office' },
  ])

class Tagged<T> extends Collection<T> {
  tag(): string {
    return `tagged:${this.count()}`
  }
}

describe('a subclass keeps its class', () => {
  test('methods that return the same items return the subclass', () => {
    const items = new Tagged([3, 1, 2, 2])
    const results = [
      items.filter((n) => n > 1),
      items.reject((n) => n > 2),
      items.where((n) => n, '>', 1),
      items.whereIn((n) => n, [1]),
      items.whereNotIn((n) => n, [1]),
      items.sortBy((n) => n),
      items.sortByDesc((n) => n),
      items.unique(),
      items.take(2),
      items.skip(1),
      items.slice(1, 2),
      items.values(),
      items.concat([9]),
      ...items.partition((n) => n > 1),
      ...items.chunk(2).all(),
      ...Object.values(items.groupBy((n) => n)),
    ]
    for (const result of results) {
      expect(result).toBeInstanceOf(Tagged)
      expect(result).not.toBe(items)
    }
    expect(items.filter((n) => n > 1).tag()).toBe('tagged:3')
  })

  test('methods that change the items return a base collection', () => {
    const items = new Tagged([1, 2])
    expect(items.map((n) => n * 2)).not.toBeInstanceOf(Tagged)
    expect(items.map((n) => n * 2)).toBeInstanceOf(Collection)
    expect(items.pluck('toFixed' as never)).not.toBeInstanceOf(Tagged)
    expect(items.flatMap((n) => [n, n])).not.toBeInstanceOf(Tagged)
    expect(items.chunk(1)).not.toBeInstanceOf(Tagged)
  })
})

describe('reading by position', () => {
  test('get / has / hasAny', () => {
    const names = collect(['Taylor', 'Abigail'])
    expect(names.get(1)).toBe('Abigail')
    expect(names.get(5)).toBeUndefined()
    expect(names.get(5, 'none')).toBe('none')
    expect(names.get(5, () => 'lazy')).toBe('lazy')
    expect(names.get(-1, 'none')).toBe('none')
    expect(names.has(0)).toBe(true)
    expect(names.has(0, 1)).toBe(true)
    expect(names.has([0, 2])).toBe(false)
    expect(names.hasAny([2, 1])).toBe(true)
    expect(names.hasAny(2, 3)).toBe(false)
    expect(collect().hasAny(0)).toBe(false)
  })

  test('search returns the index or false; loose unless strict', () => {
    const numbers = collect<number | string>([2, 4, 6, 8])
    expect(numbers.search(4)).toBe(1)
    expect(numbers.search('4')).toBe(1)
    expect(numbers.search('4', true)).toBe(false)
    expect(numbers.search((item) => Number(item) > 5)).toBe(2)
    expect(numbers.search(9)).toBe(false)
  })

  test('before / after', () => {
    const numbers = collect<number | string>([1, 2, 3, 4, 5])
    expect(numbers.after(3)).toBe(4)
    expect(numbers.after(5)).toBeUndefined()
    expect(numbers.after('4')).toBe(5)
    expect(numbers.after('4', true)).toBeUndefined()
    expect(numbers.after((item) => Number(item) > 3)).toBe(5)
    expect(numbers.before(3)).toBe(2)
    expect(numbers.before(1)).toBeUndefined()
    expect(numbers.before('4', true)).toBeUndefined()
    expect(numbers.before((item) => Number(item) > 4)).toBe(4)
    expect(numbers.before(9)).toBeUndefined()
  })
})

describe('testing the items', () => {
  test('every: a callback, a truthy key, or a where condition', () => {
    expect(collect([1, 2, 3, 4]).every((value) => value > 2)).toBe(false)
    expect(collect<number>([]).every((value) => value > 2)).toBe(true)
    expect(products().every('category')).toBe(true)
    expect(products().every('stock')).toBe(false)
    expect(products().every('category', 'furniture')).toBe(false)
    expect(products().every('name', '!=', '')).toBe(true)
  })

  test('some is contains; contains takes a where condition too', () => {
    expect(collect([1, 2]).some(2)).toBe(true)
    expect(products().some((product) => product.price === null)).toBe(true)
    expect(products().contains('price', '>', 150)).toBe(true)
    expect(products().contains('price', '>', 250)).toBe(false)
  })

  test('containsStrict / doesntContain / doesntContainStrict', () => {
    expect(collect([1, 2]).containsStrict(2)).toBe(true)
    expect(collect<number | string>([1, 2]).containsStrict('2')).toBe(false)
    expect(products().containsStrict('name', 'Pen')).toBe(true)
    expect(collect([1, 2, 3]).doesntContain((value) => value < 2)).toBe(false)
    expect(products().doesntContain('name', 'Bookcase')).toBe(true)
    expect(collect<number | string>([1, 2]).doesntContainStrict('1')).toBe(true)
    expect(collect([1, 2]).doesntContainStrict(1)).toBe(false)
  })

  test('containsOneItem', () => {
    expect(collect([]).containsOneItem()).toBe(false)
    expect(collect(['1']).containsOneItem()).toBe(true)
    expect(collect([1, 2, 3]).containsOneItem((value) => value === 2)).toBe(true)
    expect(collect([1, 2, 3]).containsOneItem((value) => value > 1)).toBe(false)
  })
})

describe('one item or an error', () => {
  test('sole: the only match, else ItemNotFoundError or MultipleItemsFoundError', () => {
    expect(collect([1, 2, 3, 4]).sole((value) => value === 2)).toBe(2)
    expect(products().sole('name', 'Chair').price).toBe(100)
    expect(products().sole('price', '>', 150).name).toBe('Desk')
    expect(collect(['only']).sole()).toBe('only')
    expect(() => collect([1, 2]).sole((value) => value > 5)).toThrow(ItemNotFoundError)
    const error = (() => {
      try {
        products().sole('category', 'furniture')
      } catch (caught) {
        return caught
      }
    })() as MultipleItemsFoundError
    expect(error).toBeInstanceOf(MultipleItemsFoundError)
    expect(error.message).toBe('2 items were found.')
    expect(error.count).toBe(2)
  })

  test('firstOrFail', () => {
    expect(collect([1, 2, 3, 4]).firstOrFail((value) => value > 2)).toBe(3)
    expect(products().firstOrFail('category', 'office').name).toBe('Pen')
    expect(collect([0]).firstOrFail()).toBe(0)
    expect(() => collect([]).firstOrFail()).toThrow(ItemNotFoundError)
    expect(() => products().firstOrFail('price', '>', 500)).toThrow('Item not found.')
  })

  test('value: the key of the first item that has it', () => {
    expect(products().value('price')).toBe(200)
    expect(collect<{ a?: number }>([{}, { a: 2 }]).value('a')).toBe(2)
    expect(collect<{ a?: number }>([{}]).value('a', 'none')).toBe('none')
  })
})

describe('where conditions', () => {
  test('where and firstWhere with only a key keep truthy values', () => {
    expect(products().where('stock').pluck('name').all()).toEqual(['Desk'])
    expect(products().firstWhere('price')?.name).toBe('Desk')
  })

  test('whereStrict / whereInStrict / whereNotInStrict', () => {
    const items = collect<{ v: number | string }>([{ v: 1 }, { v: '1' }, { v: 2 }])
    expect(items.where('v', 1).count()).toBe(2)
    expect(items.whereStrict('v', 1).count()).toBe(1)
    expect(items.whereInStrict('v', [1, 2]).count()).toBe(2)
    expect(items.whereNotInStrict('v', [1, 2]).all()).toEqual([{ v: '1' }])
  })

  test('whereNull / whereNotNull treat a missing key as null', () => {
    expect(products().whereNull('price').pluck('name').all()).toEqual(['Pen'])
    expect(products().whereNull('stock').pluck('name').all()).toEqual(['Pen'])
    expect(products().whereNotNull('price').pluck('name').all()).toEqual(['Desk', 'Chair'])
    expect(collect([1, null, undefined, 2]).whereNull().count()).toBe(2)
    expect(collect([1, null, 2]).whereNotNull().all()).toEqual([1, 2])
  })

  test('whereBetween / whereNotBetween', () => {
    const items = collect([{ price: 100 }, { price: 150 }, { price: 200 }, { price: 80 }])
    expect(items.whereBetween('price', [100, 150]).pluck('price').all()).toEqual([100, 150])
    expect(items.whereNotBetween('price', [100, 150]).pluck('price').all()).toEqual([200, 80])
  })

  test('whereInstanceOf takes a class or several', () => {
    class Cat {}
    class Dog {}
    const pets = collect<unknown>([new Cat(), new Dog(), new Cat(), 'fish'])
    expect(pets.whereInstanceOf(Cat).count()).toBe(2)
    expect(pets.whereInstanceOf([Cat, Dog]).count()).toBe(3)
  })
})

describe('comparing collections', () => {
  test('duplicates: the repeated values (loose), or strictly', () => {
    expect(collect(['a', 'b', 'a', 'c', 'b']).duplicates().all()).toEqual(['a', 'b'])
    const employees = collect([
      { email: 'abigail@example.com', position: 'Developer' },
      { email: 'james@example.com', position: 'Designer' },
      { email: 'victoria@example.com', position: 'Developer' },
    ])
    expect(employees.duplicates('position').all()).toEqual(['Developer'])
    expect(employees.duplicates((employee) => employee.position.length).all()).toEqual([9])
    expect(collect<number | string>([1, '1', 2]).duplicates().all()).toEqual(['1'])
    expect(collect<number | string>([1, '1', 2]).duplicatesStrict().all()).toEqual([])
  })

  test('diff / diffUsing / intersect / intersectUsing', () => {
    expect(collect([1, 2, 3, 4, 5]).diff([2, 4, 6, 8]).all()).toEqual([1, 3, 5])
    expect(collect([1, 2, 3, 4, 5]).diff(collect([5])).all()).toEqual([1, 2, 3, 4])
    const insensitive = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase())
    expect(collect(['Desk', 'Sofa', 'Chair']).diffUsing(['desk', 'chair'], insensitive).all()).toEqual(['Sofa'])
    expect(collect(['Desk', 'Sofa', 'Chair', 'Bookcase']).intersect(['Desk', 'Chair', 'Bookcase']).all()).toEqual(['Desk', 'Chair', 'Bookcase'])
    expect(collect(['Desk', 'Sofa', 'Chair']).intersectUsing(['desk', 'chair', 'bookcase'], insensitive).all()).toEqual(['Desk', 'Chair'])
  })
})
