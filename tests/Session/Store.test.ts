import { ArraySessionHandler, Store } from '@orieljs/session'
import { Encrypter } from '@orieljs/encryption'
import { beforeEach, describe, expect, test } from 'vitest'

let handler: ArraySessionHandler
beforeEach(() => {
  handler = new ArraySessionHandler(120)
})

/** One "request": a fresh Store on the same id, started. */
async function request(id?: string, encrypter?: Encrypter): Promise<Store> {
  const store = new Store('oriel_session', handler, id, encrypter)
  await store.start()
  return store
}

describe('starting and saving', () => {
  test('a new session gets a 40-character id and a CSRF token; data round-trips through the handler', async () => {
    const first = await request()
    expect(first.getId()).toMatch(/^[a-zA-Z0-9]{40}$/)
    expect(first.token()).toMatch(/^[a-zA-Z0-9]{40}$/)
    expect(first.isStarted()).toBe(true)
    first.put('user', { name: 'Ann' })
    first.put({ theme: 'dark', 'cart.items': [1] })
    await first.save()
    expect(first.isStarted()).toBe(false)

    const second = await request(first.getId())
    expect(second.get('user')).toEqual({ name: 'Ann' })
    expect(second.get('cart')).toEqual({ items: [1] })
    expect(second.token()).toBe(first.token())
    expect(second.getName()).toBe('oriel_session')
  })

  test('an invalid or foreign id is replaced by a fresh one', () => {
    const valid = 'a'.repeat(40)
    expect(new Store('s', handler, valid).getId()).toBe(valid)
    for (const bad of ['../../etc/passwd', 'short', `${'a'.repeat(39)}!`, undefined]) {
      const id = new Store('s', handler, bad).getId()
      expect(id).toMatch(/^[a-zA-Z0-9]{40}$/)
      expect(id).not.toBe(bad)
    }
  })

  test('a corrupt payload starts an empty session', async () => {
    const id = 'b'.repeat(40)
    await handler.write(id, 'not json')
    const store = await request(id)
    expect(Object.keys(store.all())).toEqual(['_token'])
  })
})

describe('reading and writing attributes', () => {
  test('get/has/exists/missing/pull/push/forget/increment/only/except', async () => {
    const s = await request()
    s.put({ a: 1, n: null, 'deep.key': 'v' })
    expect(s.get('deep.key')).toBe('v')
    expect(s.get('nope', 'fallback')).toBe('fallback')
    expect(s.has('n')).toBe(false)
    expect(s.exists('n')).toBe(true)
    expect(s.missing('nope')).toBe(true)
    s.push('list', 'x')
    s.push('list', 'y')
    expect(s.get('list')).toEqual(['x', 'y'])
    expect(s.pull('a')).toBe(1)
    expect(s.has('a')).toBe(false)
    expect(s.increment('count')).toBe(1)
    expect(s.increment('count', 4)).toBe(5)
    expect(s.decrement('count')).toBe(4)
    expect(s.only(['count'])).toEqual({ count: 4 })
    expect(Object.keys(s.except(['_token', 'deep', 'n', 'list']))).toEqual(['count'])
    s.forget('deep.key', 'list')
    expect(s.get('deep')).toEqual({})
    expect(s.remove('count')).toBe(4)
    s.flush()
    expect(s.all()).toEqual({})
  })

  test('previousUrl() and setPreviousUrl() use _previous.url', async () => {
    const s = await request()
    expect(s.previousUrl()).toBeUndefined()
    s.setPreviousUrl('http://localhost/posts')
    expect(s.get('_previous')).toEqual({ url: 'http://localhost/posts' })
    expect(s.previousUrl()).toBe('http://localhost/posts')
  })
})

describe('flash data (lives exactly one more request)', () => {
  test('flash() survives the next request and is gone after it', async () => {
    const one = await request()
    one.flash('status', 'Saved!')
    expect(one.get('status')).toBe('Saved!')
    await one.save()

    const two = await request(one.getId())
    expect(two.get('status')).toBe('Saved!')
    await two.save()

    const three = await request(one.getId())
    expect(three.has('status')).toBe(false)
    expect(three.get('_flash')).toEqual({ old: [], new: [] })
  })

  test('now() is visible in this request only', async () => {
    const one = await request()
    one.now('notice', 'Now only')
    expect(one.get('notice')).toBe('Now only')
    await one.save()
    expect((await request(one.getId())).has('notice')).toBe(false)
  })

  test('reflash() keeps everything one more request; keep() only the named keys', async () => {
    const one = await request()
    one.flash('a', 1)
    one.flash('b', 2)
    await one.save()

    const two = await request(one.getId())
    two.reflash()
    await two.save()
    const three = await request(one.getId())
    expect([three.get('a'), three.get('b')]).toEqual([1, 2])
    three.keep('b')
    await three.save()

    const four = await request(one.getId())
    expect(four.has('a')).toBe(false)
    expect(four.get('b')).toBe(2)
  })

  test('flashing a key again during its last request keeps it for another request', async () => {
    const one = await request()
    one.flash('status', 'first')
    await one.save()
    const two = await request(one.getId())
    two.flash('status', 'second')
    await two.save()
    expect((await request(one.getId())).get('status')).toBe('second')
  })

  test('flashInput() and getOldInput() round-trip old input', async () => {
    const one = await request()
    one.flashInput({ name: 'Ann', address: { city: 'Pune' } })
    await one.save()
    const two = await request(one.getId())
    expect(two.getOldInput('name')).toBe('Ann')
    expect(two.getOldInput('address.city')).toBe('Pune')
    expect(two.getOldInput('email', 'none')).toBe('none')
    expect(two.getOldInput()).toEqual({ name: 'Ann', address: { city: 'Pune' } })
    expect(two.hasOldInput()).toBe(true)
    expect(two.hasOldInput('email')).toBe(false)
    await two.save()
    expect((await request(one.getId())).hasOldInput()).toBe(false)
  })
})

describe('regenerating and invalidating (fixation)', () => {
  test('regenerate() changes the id and token and keeps the data; with destroy the old record is gone', async () => {
    const s = await request()
    s.put('cart', [1])
    await s.save()
    const oldId = s.getId()
    const oldToken = s.token()

    const again = await request(oldId)
    await again.regenerate(true)
    expect(again.getId()).not.toBe(oldId)
    expect(again.token()).not.toBe(oldToken)
    expect(again.get('cart')).toEqual([1])
    expect(await handler.read(oldId)).toBe('')
  })

  test('migrate() changes the id but keeps the CSRF token', async () => {
    const s = await request()
    const token = s.token()
    const id = s.getId()
    await s.migrate()
    expect(s.getId()).not.toBe(id)
    expect(s.token()).toBe(token)
  })

  test('invalidate() flushes the data, changes the id and destroys the old record', async () => {
    const s = await request()
    s.put('user', 1)
    await s.save()
    const oldId = s.getId()
    const again = await request(oldId)
    await again.invalidate()
    expect(again.all()).toEqual({})
    expect(again.getId()).not.toBe(oldId)
    expect(await handler.read(oldId)).toBe('')
  })
})

describe('encrypted sessions', () => {
  test('the stored payload is encrypted and still round-trips; an undecryptable payload starts empty', async () => {
    const encrypter = new Encrypter(new Uint8Array(32).fill(2))
    const s = await request(undefined, encrypter)
    s.put('secret', 'value')
    await s.save()
    expect(handler.raw(s.getId())).not.toContain('secret')
    expect((await request(s.getId(), encrypter)).get('secret')).toBe('value')
    expect((await request(s.getId(), new Encrypter(new Uint8Array(32).fill(3)))).has('secret')).toBe(false)
  })
})

describe('ArraySessionHandler', () => {
  test('expires sessions older than the lifetime and garbage-collects them', async () => {
    let now = 1_000_000
    const h = new ArraySessionHandler(1, () => now)
    await h.write('x', 'data')
    now += 59_000
    expect(await h.read('x')).toBe('data')
    now += 2_000
    expect(await h.read('x')).toBe('')
    await h.gc(60)
    expect(h.raw('x')).toBeUndefined()
    await h.write('y', 'd')
    await h.destroy('y')
    expect(await h.read('y')).toBe('')
  })
})
