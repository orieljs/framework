import { Arr } from '@orieljs/support'
import { expect, test } from 'vitest'

const data = () => ({ app: { name: 'Oriel', debug: false }, items: [{ name: 'a' }, { name: 'b' }], nil: null })

test('get with dot notation, array indexes and defaults', () => {
  expect(Arr.get(data(), 'app.name')).toBe('Oriel')
  expect(Arr.get(data(), 'app.debug', true)).toBe(false) // false is a value, not missing
  expect(Arr.get(data(), 'items.1.name')).toBe('b')
  expect(Arr.get(data(), 'app.missing', 'x')).toBe('x')
  expect(Arr.get(data(), 'nil', 'x')).toBe(null) // null is a present value
  expect(Arr.get(data(), 'nil.deeper', 'x')).toBe('x')
  expect(Arr.get(data(), 'app.name.length', 'x')).toBe('x') // don't walk into primitives
  expect(Arr.get(data(), undefined)).toEqual(data())
})

test('set creates intermediate objects; has; forget', () => {
  const obj: Record<string, unknown> = {}
  Arr.set(obj, 'database.connections.sqlite.database', ':memory:')
  expect(obj).toEqual({ database: { connections: { sqlite: { database: ':memory:' } } } })
  expect(Arr.has(obj, 'database.connections.sqlite')).toBe(true)
  expect(Arr.has(obj, 'database.nope')).toBe(false)
  Arr.forget(obj, 'database.connections.sqlite.database')
  expect(obj).toEqual({ database: { connections: { sqlite: {} } } })
})

test('set refuses prototype pollution keys', () => {
  const obj: Record<string, unknown> = {}
  expect(() => Arr.set(obj, '__proto__.polluted', 1)).toThrow()
  expect(({} as Record<string, unknown>).polluted).toBeUndefined()
})

test('dot / undot round-trip', () => {
  const flat = Arr.dot({ a: { b: 1, c: [1, 2] }, d: {} })
  expect(flat).toEqual({ 'a.b': 1, 'a.c.0': 1, 'a.c.1': 2, d: {} })
  expect(Arr.undot({ 'a.b': 1, 'c': 2 })).toEqual({ a: { b: 1 }, c: 2 })
})

test('only / except / wrap / first / last', () => {
  expect(Arr.only({ a: 1, b: 2, c: 3 }, ['a', 'c'])).toEqual({ a: 1, c: 3 })
  expect(Arr.except({ a: 1, b: 2, c: 3 }, ['b'])).toEqual({ a: 1, c: 3 })
  expect(Arr.wrap(1)).toEqual([1])
  expect(Arr.wrap([1])).toEqual([1])
  expect(Arr.wrap(null)).toEqual([])
  expect(Arr.first([1, 2, 3], (n) => n > 1)).toBe(2)
  expect(Arr.first([], undefined, 'd')).toBe('d')
  expect(Arr.last([1, 2, 3])).toBe(3)
})
