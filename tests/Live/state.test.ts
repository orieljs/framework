import { ClassRegistry as Registry } from '@orieljs/support'
import { Collection } from '@orieljs/collections'
import { LiveError } from '@orieljs/live'
import { describe, expect, test } from 'vitest'
import { canonicalJson, checksum, verifyChecksum } from '../../src/Oriel/Live/checksum'
import { insertAttributesIntoRoot, rootTag } from '../../src/Oriel/Live/html'
import { dehydrate, hydrate } from '../../src/Oriel/Live/synthesizers'

/** A saved model as far as Live can tell (the ModelInstance contract), backed by a map. */
class Post {
  static rows = new Map<number, string>([
    [1, 'Hello'],
    [2, 'World'],
  ])
  exists = true
  constructor(
    public id = 0,
    public title = '',
  ) {}
  getKey() {
    return this.id
  }
  getKeyName() {
    return 'id'
  }
  getTable() {
    return 'posts'
  }
  static async findOrFail(id: unknown) {
    const title = Post.rows.get(Number(id))
    if (title === undefined) throw Object.assign(new Error(`No query results for model [Post] ${String(id)}`), { kind: 'ModelNotFound' })
    return new Post(Number(id), title)
  }
  static query() {
    let ids: unknown[] = []
    return {
      whereIn(_column: string, values: unknown[]) {
        ids = values
        return this
      },
      async get() {
        return new Collection(ids.filter((id) => Post.rows.has(Number(id))).map((id) => new Post(Number(id), Post.rows.get(Number(id))!)))
      },
    }
  }
}

describe('dehydrate and hydrate', () => {
  const registry = new Registry()
  const roundTrip = async (value: unknown) => hydrate(JSON.parse(JSON.stringify(dehydrate(value, registry, 'x'))), registry)

  test('JSON scalars stay as they are', () => {
    for (const value of ['a', 1, 1.5, true, null]) expect(dehydrate(value, registry, 'x')).toEqual(value)
  })

  test('arrays, plain objects, dates and undefined become tuples', () => {
    const date = new Date('2026-10-01T10:00:00.000Z')
    expect(dehydrate([1, { a: date }], registry, 'x')).toEqual([[1, [{ a: ['2026-10-01T10:00:00.000Z', { s: 'dt' }] }, { s: 'obj' }]], { s: 'arr' }])
    expect(dehydrate(undefined, registry, 'x')).toEqual([null, { s: 'u' }])
  })

  test('round trips keep types', async () => {
    const value = { list: [1, 'two', null], when: new Date(0), nested: { deep: [true] }, missing: undefined }
    expect(await roundTrip(value)).toEqual(value)
    expect((await roundTrip(new Date(0))) instanceof Date).toBe(true)
  })

  test('models are stored as class and key and fetched again', async () => {
    expect(dehydrate(new Post(1, 'Hello'), registry, 'post')).toEqual([null, { s: 'mdl', class: 'Post', key: 1 }])
    const post = (await roundTrip(new Post(1, 'stale title'))) as Post
    expect(post).toBeInstanceOf(Post)
    expect(post.title).toBe('Hello')
  })

  test('collections of models are stored as keys and fetched in their order', async () => {
    const posts = new Collection([new Post(2, 'World'), new Post(1, 'Hello')])
    expect(dehydrate(posts, registry, 'posts')).toEqual([null, { s: 'elcln', class: 'Post', keys: [2, 1] }])
    const restored = (await roundTrip(posts)) as Collection<Post>
    expect(restored).toBeInstanceOf(Collection)
    expect(restored.all().map((post) => post.title)).toEqual(['World', 'Hello'])
  })

  test('a collection of plain values keeps its items', async () => {
    const restored = (await roundTrip(new Collection([1, 2]))) as Collection<number>
    expect(restored.all()).toEqual([1, 2])
  })

  test('a missing model throws the database error', async () => {
    await expect(hydrate([null, { s: 'mdl', class: 'Post', key: 9 }], registry)).rejects.toMatchObject({ kind: 'ModelNotFound' })
  })

  test('unsupported values throw a LiveError naming the property', () => {
    expect(() => dehydrate(new Map(), registry, 'counter.tags')).toThrow(LiveError)
    expect(() => dehydrate(new Map(), registry, 'counter.tags')).toThrow('Property [counter.tags] holds a [Map] instance')
    expect(() => dehydrate(() => 1, registry, 'counter.fn')).toThrow('Property [counter.fn] holds a function')
    expect(() => dehydrate(Number.NaN, registry, 'counter.n')).toThrow(LiveError)
    const unsaved = Object.assign(new Post(3, 'Draft'), { exists: false })
    expect(() => dehydrate(unsaved, registry, 'counter.post')).toThrow('unsaved [Post] model')
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(() => dehydrate(cycle, registry, 'counter.cycle')).toThrow('circular reference')
  })

  test('a __proto__ key in snapshot data stays plain data', async () => {
    const restored = (await hydrate(JSON.parse('[{"__proto__":{"polluted":true}},{"s":"obj"}]'), registry)) as Record<string, unknown>
    expect(Object.getPrototypeOf(restored)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('checksum', () => {
  const key = new Uint8Array(32).fill(7)
  const payload = { data: { count: 1, list: [[1], { s: 'arr' }] }, memo: { id: 'x', name: 'counter' } }

  test('is an HMAC-SHA256 over canonical JSON (key order does not matter)', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe('{"a":[{"c":2,"d":1}],"b":1}')
    const reordered = { memo: { name: 'counter', id: 'x' }, data: { list: [[1], { s: 'arr' }], count: 1 } }
    expect(checksum(key, payload)).toMatch(/^[0-9a-f]{64}$/)
    expect(checksum(key, reordered)).toBe(checksum(key, payload))
  })

  test('verification fails for changed data, another key, or a missing checksum', () => {
    const sum = checksum(key, payload)
    expect(verifyChecksum(key, payload, sum)).toBe(true)
    expect(verifyChecksum(key, { ...payload, data: { count: 2 } }, sum)).toBe(false)
    expect(verifyChecksum(new Uint8Array(32).fill(8), payload, sum)).toBe(false)
    expect(verifyChecksum(key, payload, undefined)).toBe(false)
    expect(verifyChecksum(key, payload, sum.slice(1))).toBe(false)
  })
})

describe('root element', () => {
  test('one root element is found, whatever it contains', () => {
    expect(rootTag('<div><p>a</p><br><img src="x" /></div>', 'c')).toBe('div')
    expect(rootTag('  <!-- note --><form o:submit="save"><input value="a > b"></form>\n', 'c')).toBe('form')
    expect(rootTag('<div><script>if (a < b) document.write("</div>")</script></div>', 'c')).toBe('div')
    expect(rootTag('<input>', 'c')).toBe('input')
  })

  test('raw-text elements are closed correctly after characters that change length when lowercased', () => {
    expect(rootTag('<div><textarea>İstanbul</textarea></div>', 'c')).toBe('div')
    expect(rootTag('<div><p>İstanbul</p><script>x()</script></div>', 'c')).toBe('div')
    expect(rootTag('<div><p>İİ</p><STYLE>a { color: red }</STYLE><title>İ</TITLE></div>', 'c')).toBe('div')
  })

  test('several roots, text outside the root or no element at all throw', () => {
    for (const html of ['<div>a</div><div>b</div>', 'text<div></div>', '<div></div>text', 'plain text', '', '<div>']) {
      expect(() => rootTag(html, 'counter')).toThrow('Live only supports one HTML element per component')
    }
  })

  test('attributes go right after the root tag name, escaped', () => {
    expect(insertAttributesIntoRoot('<div class="a">x</div>', { 'o:id': 'abc', 'o:snapshot': '{"a":"<b>"}' })).toBe(
      '<div o:id="abc" o:snapshot="{&quot;a&quot;:&quot;&lt;b&gt;&quot;}" class="a">x</div>',
    )
  })
})
