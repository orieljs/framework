import { ErrorBag } from '@orieljs/live'
import { SessionMessageBag } from '@orieljs/session'
import { MessageBagImpl } from '@orieljs/validation'
import { beforeEach, describe, expect, test } from 'vitest'

let bag: MessageBagImpl

beforeEach(() => {
  bag = new MessageBagImpl()
})

describe('empty bag', () => {
  test('isEmpty/count/all/first/has/get/toObject on an empty bag', () => {
    expect(bag.isEmpty()).toBe(true)
    expect(bag.count()).toBe(0)
    expect(bag.all()).toEqual([])
    expect(bag.first()).toBeUndefined()
    expect(bag.first('email')).toBeUndefined()
    expect(bag.has('email')).toBe(false)
    expect(bag.get('email')).toEqual([])
    expect(bag.toObject()).toEqual({})
  })
})

describe('add', () => {
  test('accumulates multiple messages per key, in order', () => {
    bag.add('email', 'The email field is required.')
    bag.add('email', 'The email must be a valid email address.')
    expect(bag.get('email')).toEqual(['The email field is required.', 'The email must be a valid email address.'])
    expect(bag.has('email')).toBe(true)
    expect(bag.count()).toBe(2)
    expect(bag.isEmpty()).toBe(false)
  })

  test('first(key) returns the first message for that key; first() returns the first message overall', () => {
    bag.add('name', 'The name field is required.')
    bag.add('email', 'The email field is required.')
    expect(bag.first('name')).toBe('The name field is required.')
    expect(bag.first()).toBe('The name field is required.')
  })

  test('all() flattens every key in insertion order', () => {
    bag.add('a', 'a1')
    bag.add('b', 'b1')
    bag.add('a', 'a2')
    expect(bag.all()).toEqual(['a1', 'a2', 'b1'])
  })

  test('toObject() returns a plain snapshot, not a live reference', () => {
    bag.add('a', 'a1')
    const snapshot = bag.toObject()
    bag.add('a', 'a2')
    expect(snapshot).toEqual({ a: ['a1'] })
  })
})

describe('add() on every MessageBag', () => {
  test("a session's bag takes a message without changing the flashed errors", () => {
    const flashed = { title: ['The title field is required.'] }
    const errors = new SessionMessageBag(flashed)
    errors.add('title', 'The title is taken.')
    errors.add('body', 'The body field is required.')
    expect(errors.get('title')).toEqual(['The title field is required.', 'The title is taken.'])
    expect(errors.first('body')).toBe('The body field is required.')
    expect(errors.count()).toBe(3)
    expect(flashed).toEqual({ title: ['The title field is required.'] })
  })

  test("a Live component's ErrorBag adds to the component's errors, as addError() does", () => {
    const messages: Record<string, string[]> = { title: ['The title field is required.'] }
    const errors = new ErrorBag(messages)
    errors.add('title', 'The title is taken.')
    errors.add('body', 'The body field is required.')
    expect(errors.get('title')).toEqual(['The title field is required.', 'The title is taken.'])
    expect(messages).toEqual({ title: ['The title field is required.', 'The title is taken.'], body: ['The body field is required.'] })
  })
})
