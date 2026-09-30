import { AssertableJson } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'

const data = {
  id: 1,
  name: 'Ann',
  email: null,
  tags: ['a', 'b'],
  posts: [
    { id: 10, title: 'First', published: true },
    { id: 11, title: 'Second', published: false },
  ],
  meta: { total: 2, ratio: 0.5 },
}
const json = () => AssertableJson.fromJson(structuredClone(data))
const fails = (run: () => unknown, message: string | RegExp) => expect(run).toThrow(message)

describe('has / missing / count', () => {
  test('has() checks presence, sizes and nested dot paths', () => {
    json().has('id').has('posts', 2).has('meta.total').has(6)
    fails(() => json().has('nope'), 'Property [nope] does not exist.')
    fails(() => json().has('posts', 3), 'Property [posts] does not have the expected size.')
    fails(() => json().has(5), 'Root level does not have the expected size.')
  })

  test('has(key, callback) scopes into the property and requires every key to be checked', () => {
    json().has('meta', (meta) => meta.where('total', 2).where('ratio', 0.5))
    fails(() => json().has('meta', (meta) => meta.where('total', 2)), 'Unexpected properties were found in scope [meta].')
    json().has('meta', (meta) => meta.where('total', 2).etc())
  })

  test('has(key, length, callback) checks the size and scopes onto the first element', () => {
    json().has('posts', 2, (post) => post.where('id', 10).where('title', 'First').where('published', true))
    fails(() => json().has('posts', 2, (post) => post.where('id', 10)), 'Unexpected properties were found in scope [posts.0].')
    fails(() => json().has('posts', 2, (post) => post.where('id', 11)), 'Property [posts.0.id] does not match the expected value.')
  })

  test('hasAll, hasAny, missing, missingAll, countBetween', () => {
    json().hasAll(['id', 'name']).hasAll({ posts: 2, tags: 2 }).hasAny(['nope', 'name']).missing('password').missingAll(['a', 'b'])
    json().countBetween('posts', 1, 3)
    fails(() => json().hasAny(['x', 'y']), 'None of properties [x, y] exist.')
    fails(() => json().missing('id'), 'Property [id] was found while it was expected to be missing.')
    fails(() => json().countBetween('posts', 3, 4), 'Property [posts] size is not between 3 and 4.')
  })
})

describe('matching', () => {
  test('where() compares deeply, ignoring key order; a callback receives the value', () => {
    json().where('meta', { ratio: 0.5, total: 2 }).where('name', (name: unknown) => name === 'Ann')
    fails(() => json().where('name', 'Bob'), 'Property [name] does not match the expected value.')
    fails(() => json().where('name', () => false), 'Property [name] was marked as invalid using a closure.')
  })

  test('where() serializes expected values like the response (dates become strings)', () => {
    AssertableJson.fromJson({ at: '2026-09-30T00:00:00.000Z' }).where('at', new Date('2026-09-30T00:00:00.000Z'))
  })

  test('whereNot, whereNull, whereNotNull, whereAll', () => {
    json().whereNot('name', 'Bob').whereNull('email').whereNotNull('name').whereAll({ id: 1, name: 'Ann' })
    fails(() => json().whereNull('name'), 'Property [name] should be null.')
    fails(() => json().whereNotNull('email'), 'Property [email] should not be null.')
  })

  test('whereType and whereAllType use PHP type names', () => {
    json().whereType('id', 'integer').whereType('meta.ratio', 'double').whereType('email', 'string|null').whereType('tags', 'array').whereType('meta', 'array')
    json().whereAllType({ name: 'string', posts: ['array'] })
    fails(() => json().whereType('id', 'string'), 'Property [id] is not of expected type [string].')
  })

  test('whereContains checks list members and substrings', () => {
    json().whereContains('tags', 'a').whereContains('tags', ['a', 'b']).whereContains('name', 'An')
    json().whereContains('posts', (post: { id: number }) => post.id === 11)
    fails(() => json().whereContains('tags', 'z'), 'Property [tags] does not contain ["z"].')
  })
})

describe('scoping', () => {
  test('first() and each() scope onto elements', () => {
    json().has('posts', (posts) => posts.each((post) => post.whereType('id', 'integer').etc()))
    json().has('posts', (posts) => posts.first((post) => post.where('id', 10).etc()).etc())
    fails(() => AssertableJson.fromJson([]).first(() => undefined), 'Cannot scope directly onto the first element of the root level because it is empty.')
  })

  test('first() and each() count their element as checked, so a one-element list needs no etc()', () => {
    const single = () => AssertableJson.fromJson({ posts: [{ id: 1 }] })
    single().has('posts', (posts) => posts.first((post) => post.where('id', 1)))
    single().has('posts', (posts) => posts.each((post) => post.where('id', 1)))
    fails(() => json().has('posts', (posts) => posts.first((post) => post.where('id', 10).etc())), 'Unexpected properties were found in scope [posts].')
  })

  test('when() runs a callback conditionally', () => {
    json().when(false, (j) => j.has('nope')).when(true, (j) => j.has('id'))
  })
})

describe('dotted keys', () => {
  const errors = () => AssertableJson.fromJson({ errors: { 'items.0.name': ['Required'], other: ['x'] } })

  test('a literal key with dots is matched before the dot path, and scopes work', () => {
    errors().has('errors', (bag) => bag.has('items.0.name', 1).where('items.0.name', ['Required']).has('other'))
    errors().has('errors', (bag) => bag.each((messages) => messages.whereType('0', 'string').etc()))
    errors().has('errors', (bag) => bag.first((messages) => messages.where('0', 'Required')).etc())
    errors().has('errors', (bag) => bag.hasAny(['items.0.name']).missing('items.0.other').etc())
    fails(() => errors().has('errors', (bag) => bag.has('other')), 'Unexpected properties were found in scope [errors].')
  })
})
