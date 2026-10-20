import { Collection } from '@orieljs/collections'
import { expectTypeOf, test } from 'vitest'

class Tagged<T> extends Collection<T> {}

test('aggregates and grouping', () => {
  const items = new Collection([{ role: 'a', age: 1 }])
  expectTypeOf(items.median('age')).toEqualTypeOf<number | undefined>()
  expectTypeOf(items.mode('role')).toEqualTypeOf<string[] | undefined>()
  expectTypeOf(items.countBy('role')).toEqualTypeOf<Record<string, number>>()
  expectTypeOf(items.mapToGroups((item) => [item.role, item.age])).toEqualTypeOf<Record<string, Collection<number>>>()
  expectTypeOf(items.mapToDictionary((item) => [item.role, item.age])).toEqualTypeOf<Record<string, number[]>>()
})

test('spreading and piping', () => {
  expectTypeOf(new Collection([[1, 2]]).mapSpread((a, b) => `${a}${b}`)).toEqualTypeOf<Collection<string>>()
  const pairs = new Tagged<[string, number]>([['a', 1]])
  expectTypeOf(pairs.eachSpread((name, age, index) => {
    expectTypeOf(name).toEqualTypeOf<string>()
    expectTypeOf(age).toEqualTypeOf<number>()
    expectTypeOf(index).toEqualTypeOf<number>()
  })).toEqualTypeOf<Tagged<[string, number]>>()
  const numbers = new Collection([1, 2])
  expectTypeOf(numbers.pipeThrough([(items) => items.count(), (count) => String(count)])).toEqualTypeOf<string>()
  expectTypeOf(numbers.reduceSpread((sum, label, n) => [sum + n, label], 0, '')).toEqualTypeOf<[number, string]>()
})

test('conditions', () => {
  const items = new Tagged([1])
  expectTypeOf(items.when(true, (c) => c.push(2))).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.when(true, () => 'done')).toEqualTypeOf<Tagged<number> | string>()
  expectTypeOf(items.whenEmpty(() => undefined)).toEqualTypeOf<Tagged<number>>()
})

test('ensure narrows the items', () => {
  const unknownItems = new Collection<unknown>([])
  expectTypeOf(unknownItems.ensure(Date)).toEqualTypeOf<Collection<Date>>()
  expectTypeOf(unknownItems.ensure('string')).toEqualTypeOf<Collection<string>>()
  expectTypeOf(unknownItems.ensure(['number', 'null'])).toEqualTypeOf<Collection<number | null>>()
})
