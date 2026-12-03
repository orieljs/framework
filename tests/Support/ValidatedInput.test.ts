import { Collection } from '@orieljs/collections'
import { ValidatedInput } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

const input = () => new ValidatedInput({ name: 'Ann', email: 'ann@example.com', address: { city: 'Oslo', zip: '0150' }, tags: ['a', 'b'] })

describe('ValidatedInput', () => {
  test('all() gives a copy of the data', () => {
    const safe = input()
    const all = safe.all()
    all.name = 'changed'
    expect(safe.all().name).toBe('Ann')
  })

  test('only() keeps the keys given, dotted ones nested, and skips missing ones', () => {
    expect(input().only('name', 'missing' as never)).toEqual({ name: 'Ann' })
    expect(input().only(['name', 'email'])).toEqual({ name: 'Ann', email: 'ann@example.com' })
    expect(input().only('address.city' as never)).toEqual({ address: { city: 'Oslo' } })
  })

  test('except() drops the keys given, dotted ones too', () => {
    expect(input().except('email', 'tags')).toEqual({ name: 'Ann', address: { city: 'Oslo', zip: '0150' } })
    expect(input().except(['address.zip' as never, 'tags'])).toEqual({ name: 'Ann', email: 'ann@example.com', address: { city: 'Oslo' } })
  })

  test('merge() gives a new input with the values added', () => {
    const safe = input()
    const merged = safe.merge({ role: 'admin', name: 'Bo' })
    expect(merged.all()).toMatchObject({ role: 'admin', name: 'Bo', email: 'ann@example.com' })
    expect(safe.has('role' as never)).toBe(false)
  })

  test('collect() gives a Collection of the values, or of the list at a key', () => {
    const all = new ValidatedInput({ a: 1, b: 2 }).collect()
    expect(all).toBeInstanceOf(Collection)
    expect(all.all()).toEqual([1, 2])
    expect(input().collect('tags').map((tag) => String(tag).toUpperCase()).all()).toEqual(['A', 'B'])
    expect(input().collect('address').all()).toEqual(['Oslo', '0150'])
    expect(input().collect('name').all()).toEqual(['Ann'])
    expect(input().collect('missing').isEmpty()).toBe(true)
  })

  test('has() is true when every key given is there; input() reads a key, dotted or not, with a default', () => {
    expect(input().has('name', 'address.city')).toBe(true)
    expect(input().has('name', 'phone')).toBe(false)
    expect(input().input('address.city')).toBe('Oslo')
    expect(input().input('phone', 'none')).toBe('none')
    expect(input().input()).toEqual(input().all())
  })
})
