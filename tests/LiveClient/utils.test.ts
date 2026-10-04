import { describe, expect, test } from 'vitest'
import { dataGet, dataSet, duration, extract, parseCall, parseDirective } from '../../src/Oriel/LiveClient/utils'

describe('directives', () => {
  test('modifiers are separated by dashes (TSX) or dots (plain HTML)', () => {
    expect(parseDirective('o:model-live-debounce-500ms', 'title')).toEqual({ name: 'model', modifiers: ['live', 'debounce', '500ms'], value: 'title' })
    expect(parseDirective('o:model.live.debounce.500ms', 'title')).toEqual({ name: 'model', modifiers: ['live', 'debounce', '500ms'], value: 'title' })
    expect(parseDirective('o:click', 'save')).toEqual({ name: 'click', modifiers: [], value: 'save' })
    expect(parseDirective('x-data', '{}')).toBeUndefined()
  })

  test('durations', () => {
    expect(duration(['debounce', '500ms'], 150)).toBe(500)
    expect(duration(['5s'], 2500)).toBe(5000)
    expect(duration(['keep', 'alive'], 2500)).toBe(2500)
  })
})

describe('action expressions', () => {
  test('a method with JSON arguments, single quotes allowed', () => {
    expect(parseCall('save')).toEqual({ method: 'save', params: [] })
    expect(parseCall(' add(1, "two", true, null) ')).toEqual({ method: 'add', params: [1, 'two', true, null] })
    expect(parseCall("$set('title', 'it\\'s')")).toEqual({ method: '$set', params: ['title', "it's"] })
    expect(parseCall('move({"from": 1, "to": [2, 3]})')).toEqual({ method: 'move', params: [{ from: 1, to: [2, 3] }] })
  })

  test('anything else is an error', () => {
    expect(() => parseCall('alert(1); save()')).toThrow()
    expect(() => parseCall('')).toThrow("Live can't parse []")
  })
})

describe('data', () => {
  test('dotted paths', () => {
    const data: Record<string, unknown> = { items: [{ name: 'a' }] }
    expect(dataGet(data, 'items.0.name')).toBe('a')
    expect(dataGet(data, 'missing.deep')).toBeUndefined()
    dataSet(data, 'items.0.name', 'b')
    dataSet(data, 'form.title', 'x')
    expect(data).toEqual({ items: [{ name: 'b' }], form: { title: 'x' } })
  })

  test('prototype keys are never read or written', () => {
    dataSet({}, '__proto__.p', 1)
    dataSet({ a: {} }, 'a.__proto__.p', 1)
    dataSet({}, 'constructor.prototype.p', 1)
    expect(({} as Record<string, unknown>).p).toBeUndefined()
    expect(dataGet({}, 'constructor')).toBeUndefined()
    expect(dataGet({ a: {} }, 'a.__proto__')).toBeUndefined()
  })

  test('snapshot tuples become plain values', () => {
    const data = [{ list: [[1, [{ a: 2 }, { s: 'obj' }]], { s: 'arr' }], when: ['2026-10-01T00:00:00.000Z', { s: 'dt' }], post: [null, { s: 'mdl', class: 'Post', key: 1 }], gone: [null, { s: 'u' }] }, { s: 'obj' }]
    expect(extract(data)).toEqual({ list: [1, { a: 2 }], when: '2026-10-01T00:00:00.000Z', post: null, gone: undefined })
  })
})
