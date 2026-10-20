import { Collection, type LazyCollection } from '@orieljs/collections'
import { expectTypeOf, test } from 'vitest'

class Tagged<T> extends Collection<T> {}

test('slicing and mutating keep the subclass', () => {
  const items = new Tagged([3, 1, 2])
  expectTypeOf(items.sort()).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.sortBy([['toFixed', 'desc']])).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.reverse()).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.splice(1)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.split(2)).toEqualTypeOf<Collection<Tagged<number>>>()
  expectTypeOf(items.sliding(2)).toEqualTypeOf<Collection<Tagged<number>>>()
  expectTypeOf(items.takeUntil(2)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.pop()).toEqualTypeOf<number | undefined>()
  expectTypeOf(items.pop(2)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.random()).toEqualTypeOf<number>()
  expectTypeOf(items.random(2)).toEqualTypeOf<Tagged<number>>()
  expectTypeOf(items.lazy()).toEqualTypeOf<LazyCollection<number>>()
  expectTypeOf(items.collect()).toEqualTypeOf<Collection<number>>()
  expectTypeOf(items.keys()).toEqualTypeOf<Collection<number>>()
})

test('building methods type their results', () => {
  expectTypeOf(new Collection([[1, 2], [3]]).collapse()).toEqualTypeOf<Collection<number>>()
  expectTypeOf(new Collection([[1, [2, [3]]]]).flatten()).toEqualTypeOf<Collection<number>>()
  expectTypeOf(new Collection([[['a']], [['b']]]).flatten(1)).toEqualTypeOf<Collection<string[]>>()
  expectTypeOf(new Collection([1]).crossJoin(['a'], [true])).toEqualTypeOf<Collection<[number, string, boolean]>>()
  expectTypeOf(new Collection(['a']).zip([1])).toEqualTypeOf<Collection<Collection<string | number | undefined>>>()
  expectTypeOf(new Collection(['a']).combine([1])).toEqualTypeOf<Record<string, number>>()
  expectTypeOf(new Collection(['a']).pad(3, 0)).toEqualTypeOf<Collection<string | number>>()
  expectTypeOf(new Collection([{ a: 1, b: 'x' }]).select('a')).toEqualTypeOf<Collection<Pick<{ a: number; b: string }, 'a'>>>()
  expectTypeOf(new Collection([1]).transform((n) => String(n))).toEqualTypeOf<Collection<string>>()
  expectTypeOf(Collection.range(1, 3)).toEqualTypeOf<Collection<number>>()
  expectTypeOf(Collection.wrap('a')).toEqualTypeOf<Collection<string>>()
  expectTypeOf(Collection.wrap(['a'])).toEqualTypeOf<Collection<string>>()
  expectTypeOf(Collection.unwrap(new Collection(['a']))).toEqualTypeOf<string[]>()
  expectTypeOf(Collection.unwrap('a')).toEqualTypeOf<string>()
})
