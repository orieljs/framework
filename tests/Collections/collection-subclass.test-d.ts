import { Collection } from '@orieljs/collections'
import { expectTypeOf, test } from 'vitest'

class Tagged<T> extends Collection<T> {
  tag(): string {
    return 'tagged'
  }
}

test('same-item methods are typed as the subclass', () => {
  const items = new Tagged([1, 2, 3])
  expectTypeOf(items.filter((n) => n > 1)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.reject((n) => n > 1)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.sortBy((n) => n)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.unique()).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.take(1)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.whereNull()).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.diff([1])).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.partition((n) => n > 1)).toEqualTypeOf<[Tagged<number>, Tagged<number>]>()
  expectTypeOf(items.chunk(2)).toEqualTypeOf<Collection<Tagged<number>>>()
  expectTypeOf(items.groupBy((n) => n)).toEqualTypeOf<Record<string, Tagged<number>>>()
})

test('type-changing methods are typed as a base collection', () => {
  const items = new Tagged([{ id: 1, name: 'a' }])
  expectTypeOf(items.map((item) => item.id)).toEqualTypeOf<Collection<number>>()
  expectTypeOf(items.pluck('name')).toEqualTypeOf<Collection<string>>()
  expectTypeOf(items.duplicates('name')).toEqualTypeOf<Collection<string>>()
  expectTypeOf(items.duplicates((item) => item.id)).toEqualTypeOf<Collection<number>>()
  expectTypeOf(new Collection<unknown>([]).whereInstanceOf(Date)).toEqualTypeOf<Collection<Date>>()
})

test('reading methods', () => {
  const items = new Collection(['a', 'b'])
  expectTypeOf(items.get(0)).toEqualTypeOf<string | undefined>()
  expectTypeOf(items.get(0, 0)).toEqualTypeOf<string | number>()
  expectTypeOf(items.search('a')).toEqualTypeOf<number | false>()
  expectTypeOf(items.sole()).toEqualTypeOf<string>()
  expectTypeOf(items.firstOrFail()).toEqualTypeOf<string>()
  const objects = new Collection([{ price: 1 }])
  expectTypeOf(objects.value('price')).toEqualTypeOf<number | undefined>()
  expectTypeOf(objects.value('price', 'none')).toEqualTypeOf<number | string>()
})
