import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuthFactory, ExceptionHandler, HttpRequest, type Guard } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CookieJar } from '@orieljs/cookie'
import { CookieSessionHandler, DatabaseSessionHandler, FileSessionHandler, RedisSessionHandler, type RedisSessionClient } from '@orieljs/session'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest } from '../Cookie/support'
import { FakeDatabase } from './support'

const ID = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)

describe('FileSessionHandler', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oriel-sessions-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  test('writes, reads and destroys one file per session, creating the directory', async () => {
    const handler = new FileSessionHandler(join(dir, 'nested'), 120)
    await handler.write(ID, '{"a":1}')
    expect(await handler.read(ID)).toBe('{"a":1}')
    expect(readdirSync(join(dir, 'nested'))).toEqual([ID])
    await handler.destroy(ID)
    expect(await handler.read(ID)).toBe('')
  })

  test('a file older than the lifetime reads as empty and is garbage-collected', async () => {
    const handler = new FileSessionHandler(dir, 1)
    await handler.write(ID, 'old')
    await handler.write(OTHER, 'fresh')
    const past = new Date(Date.now() - 120_000)
    utimesSync(join(dir, ID), past, past)
    expect(await handler.read(ID)).toBe('')
    await handler.gc(60)
    expect(readdirSync(dir)).toEqual([OTHER])
  })

  test('ids that are not 40 alphanumerics are never turned into paths', async () => {
    writeFileSync(join(dir, 'secret'), 'do not read')
    const handler = new FileSessionHandler(join(dir, 'sessions'), 120)
    expect(await handler.read('../secret')).toBe('')
    await handler.write('../escape', 'x')
    await handler.destroy('../secret')
    expect(readdirSync(dir).sort()).toEqual(['secret'])
  })
})

describe('DatabaseSessionHandler', () => {
  test('inserts then updates the sessions row with a base64 payload and last_activity', async () => {
    const db = new FakeDatabase()
    let now = 1_700_000_000_000
    const handler = new DatabaseSessionHandler(() => db, 'sessions', 120, () => undefined, () => now)
    expect(await handler.read(ID)).toBe('')
    await handler.write(ID, '{"a":1}')
    expect(db.rows('sessions')).toEqual([{ id: ID, payload: Buffer.from('{"a":1}').toString('base64'), last_activity: 1_700_000_000 }])
    now += 5_000
    await handler.write(ID, '{"a":2}')
    expect(db.rows('sessions')).toHaveLength(1)
    expect(await handler.read(ID)).toBe('{"a":2}')
    expect(db.rows('sessions')[0]!.last_activity).toBe(1_700_000_005)
  })

  test('expired rows read as empty; gc deletes them; destroy deletes one row', async () => {
    const db = new FakeDatabase()
    let now = 1_700_000_000_000
    const handler = new DatabaseSessionHandler(() => db, 'sessions', 1, () => undefined, () => now)
    await handler.write(ID, 'x')
    await new DatabaseSessionHandler(() => db, 'sessions', 1, () => undefined, () => now + 50_000).write(OTHER, 'y')
    now += 61_000
    expect(await handler.read(ID)).toBe('')
    await handler.gc(60)
    expect(db.rows('sessions').map((row) => row.id)).toEqual([OTHER])
    await handler.destroy(OTHER)
    expect(db.rows('sessions')).toEqual([])
  })

  test('a duplicate insert (another request created the row) falls back to an update', async () => {
    const db = new FakeDatabase()
    await new DatabaseSessionHandler(() => db, 'sessions', 120).write(ID, 'first')
    await new DatabaseSessionHandler(() => db, 'sessions', 120).write(ID, 'second')
    expect(db.rows('sessions')).toHaveLength(1)
    expect(await new DatabaseSessionHandler(() => db, 'sessions', 120).read(ID)).toBe('second')
  })

  test('setExists(false) (after a migrate) makes the next write insert', async () => {
    const db = new FakeDatabase()
    const handler = new DatabaseSessionHandler(() => db, 'sessions', 120)
    await handler.write(ID, 'x')
    handler.setExists(false)
    await handler.write(OTHER, 'y')
    expect(db.rows('sessions').map((row) => row.id)).toEqual([ID, OTHER])
  })

  /** A request scope whose guard holds user `id` while `holds()` says so. */
  function signedInScope(id: number, userAgent: string, holds: () => boolean = () => true) {
    const root = new Container()
    const guard = { hasUser: holds, id: async () => id } as unknown as Guard
    root.instance(AuthFactory, { guard: () => guard } as unknown as AuthFactory)
    const scope = root.createScope()
    scope.instance(HttpRequest, fakeRequest({ headers: { 'user-agent': userAgent } }))
    return scope
  }

  test('by default a session row has the user id but no ip or user agent', async () => {
    const db = new FakeDatabase()
    const scope = signedInScope(7, 'Test')
    await new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope).write(ID, 'x')
    expect(db.rows('sessions')[0]).toMatchObject({ user_id: 7, ip_address: null, user_agent: null })
  })

  test('turning client details off clears them at the next write', async () => {
    const db = new FakeDatabase()
    const scope = signedInScope(7, 'Test')
    await new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope, undefined, { clientDetails: true }).write(ID, 'x')
    expect(db.rows('sessions')[0]).toMatchObject({ ip_address: '127.0.0.1', user_agent: 'Test' })
    await new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope).write(ID, 'y')
    expect(db.rows('sessions')).toHaveLength(1)
    expect(db.rows('sessions')[0]).toMatchObject({ ip_address: null, user_agent: null })
  })

  test('with clientDetails on, records the ip, user agent and user id', async () => {
    const db = new FakeDatabase()
    let hasUser = true
    const scope = signedInScope(42, 'x'.repeat(600), () => hasUser)
    const handler = new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope, undefined, { clientDetails: true })
    await handler.write(ID, 'x')
    expect(db.rows('sessions')[0]).toMatchObject({ ip_address: '127.0.0.1', user_id: 42 })
    expect(String(db.rows('sessions')[0]!.user_agent)).toHaveLength(500)
    hasUser = false
    await handler.write(ID, 'y')
    expect(db.rows('sessions')[0]!.user_id).toBeNull()
  })

  test('a session write succeeds when the default guard cannot be built', async () => {
    const db = new FakeDatabase()
    const root = new Container()
    root.instance(AuthFactory, { guard: () => { throw new Error('Auth guard [web] is not defined.') } } as unknown as AuthFactory)
    const scope = root.createScope()
    scope.instance(HttpRequest, fakeRequest())
    const handler = new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope)
    await handler.write(ID, 'x')
    expect(db.rows('sessions')).toHaveLength(1)
    expect(db.rows('sessions')[0]!.user_id).toBeNull()
  })

  test('the guard failure is reported (a failing reporter is ignored), while hasUser()/id() errors still surface', async () => {
    const db = new FakeDatabase()
    const reported: unknown[] = []
    const root = new Container()
    root.instance(AuthFactory, { guard: () => { throw new Error('no model') } } as unknown as AuthFactory)
    root.instance(ExceptionHandler, { report: async (error: unknown) => { reported.push(error) } } as unknown as ExceptionHandler)
    const scope = root.createScope()
    await new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope).write(ID, 'x')
    expect(reported).toHaveLength(1)
    root.instance(ExceptionHandler, { report: () => { throw new Error('reporter down') } } as unknown as ExceptionHandler)
    await new DatabaseSessionHandler(() => db, 'sessions', 120, () => scope).write(OTHER, 'y')
    expect(db.rows('sessions')).toHaveLength(2)

    const broken = new Container()
    broken.instance(AuthFactory, { guard: () => ({ hasUser: () => true, id: async () => { throw new Error('lookup failed') } }) } as unknown as AuthFactory)
    await expect(new DatabaseSessionHandler(() => db, 'sessions', 120, () => broken).write(ID, 'z')).rejects.toThrow('lookup failed')
  })
})

describe('CookieSessionHandler', () => {
  test('queues the payload as a cookie named after the id and reads it back from the request', async () => {
    const jar = new CookieJar()
    const now = 1_700_000_000_000
    const writer = new CookieSessionHandler(() => jar, () => undefined, 120, false, () => now)
    await writer.write(ID, '{"a":1}')
    const [cookie] = jar.queued()
    expect(cookie).toMatchObject({ name: ID, minutes: 120 })
    const request = fakeRequest({ headers: { cookie: `${ID}=${encodeURIComponent(cookie!.value)}` } })
    const reader = new CookieSessionHandler(() => jar, () => request, 120, false, () => now + 1000)
    expect(await reader.read(ID)).toBe('{"a":1}')
    const late = new CookieSessionHandler(() => jar, () => request, 120, false, () => now + 121 * 60_000)
    expect(await late.read(ID)).toBe('')
  })

  test('expire_on_close writes a session cookie; destroy queues a forget; garbage reads as empty', async () => {
    const jar = new CookieJar()
    const handler = new CookieSessionHandler(() => jar, () => fakeRequest({ headers: { cookie: `${ID}=junk` } }), 120, true)
    await handler.write(ID, 'x')
    expect(jar.queued()[0]!.minutes).toBe(0)
    await handler.destroy(ID)
    expect(jar.queued()[0]!.minutes).toBeLessThan(0)
    expect(await handler.read(ID)).toBe('')
    expect(await new CookieSessionHandler(() => jar, () => undefined, 120).read(ID)).toBe('')
  })
})

describe('RedisSessionHandler (with an in-memory client)', () => {
  test('uses prefixed keys with a TTL of the lifetime', async () => {
    const calls: unknown[][] = []
    const store = new Map<string, string>()
    const client: RedisSessionClient = {
      get: async (key) => store.get(key) ?? null,
      set: async (key, value, mode, seconds) => { calls.push([key, mode, seconds]); store.set(key, value); return 'OK' },
      del: async (key) => Number(store.delete(key)),
    }
    const handler = new RedisSessionHandler(client, 120)
    await handler.write(ID, 'data')
    expect(calls).toEqual([[`oriel_session:${ID}`, 'EX', 7200]])
    expect(await handler.read(ID)).toBe('data')
    await handler.destroy(ID)
    expect(await handler.read(ID)).toBe('')
    await expect(handler.gc()).resolves.toBeUndefined()
  })
})
