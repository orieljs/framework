import { ErrorBag } from '@orieljs/live'
import { MessageBagImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

describe.each([
  ['MessageBagImpl', () => new MessageBagImpl()],
  ["Live's ErrorBag", () => new ErrorBag({})],
])('%s', (_name, make) => {
  test("an empty bag has no messages for Object's own names", () => {
    const bag = make()
    for (const key of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
      expect(bag.has(key), key).toBe(false)
      expect(bag.get(key), key).toEqual([])
      expect(bag.first(key), key).toBeUndefined()
    }
  })

  test("a message for a field named after one of Object's names is kept as any other", () => {
    const bag = make()
    bag.add('toString', 'The toString field is required.')
    bag.add('__proto__', 'The __proto__ field is required.')
    expect(bag.get('toString')).toEqual(['The toString field is required.'])
    expect(bag.get('__proto__')).toEqual(['The __proto__ field is required.'])
    expect(bag.has('constructor')).toBe(false)
  })
})
