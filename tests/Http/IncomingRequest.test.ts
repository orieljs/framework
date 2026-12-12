import type { RequestSource } from '@orieljs/contracts'
import { fromEntries, IncomingRequest, isBlank, parseBracketKey, sanitize, transformLeaves } from '@orieljs/http'
import { describe, expect, test } from 'vitest'

const make = (url: string, init?: RequestInit) => new IncomingRequest(new Request(`http://localhost${url}`, init)).load()

const form = (body: string, method = 'POST') =>
  make('/submit', { method, body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })

const json = (body: string, method = 'POST') => make('/api', { method, body, headers: { 'content-type': 'application/json' } })

describe('input helpers', () => {
  test('parseBracketKey follows PHP', () => {
    expect(parseBracketKey('user[name]')).toEqual(['user', 'name'])
    expect(parseBracketKey('tags[]')).toEqual(['tags', ''])
    expect(parseBracketKey('a[b][]')).toEqual(['a', 'b', ''])
    expect(parseBracketKey('plain')).toEqual(['plain'])
    expect(parseBracketKey('broken[x')).toEqual(['broken[x'])
  })

  test('fromEntries nests brackets, turns 0..n-1 keys into lists and drops dangerous keys', () => {
    expect(
      fromEntries([
        ['user[name]', 'Ann'],
        ['tags[]', 'a'],
        ['tags[]', 'b'],
        ['matrix[0][]', '1'],
        ['map[x]', '1'],
        ['__proto__[polluted]', 'yes'],
        ['user[constructor][prototype]', 'yes'],
      ]),
    ).toEqual({ user: { name: 'Ann' }, tags: ['a', 'b'], matrix: [['1']], map: { x: '1' } })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test('fromEntries takes 64 bracket levels and refuses 65', () => {
    const key = (levels: number) => 'a' + '[b]'.repeat(levels)
    let leaf: unknown = fromEntries([[key(64), 'x']])
    for (let i = 0; i < 64; i++) leaf = (leaf as Record<string, unknown>)[i === 0 ? 'a' : 'b']
    expect((leaf as Record<string, unknown>).b).toBe('x')
    expect(() => fromEntries([[key(65), 'x']])).toThrow(expect.objectContaining({ status: 400, message: 'The request input is nested too deeply.' }))
    expect(() => fromEntries([['a' + '[]'.repeat(65), 'x']])).toThrow('The request input is nested too deeply.')
  })

  test('fromEntries parses many list entries in linear time', () => {
    const count = 50_000
    const entries = Array.from({ length: count }, (_, i) => ['a[]', String(i)] as const)
    const started = performance.now()
    const parsed = fromEntries(entries) as { a: string[] }
    expect(performance.now() - started).toBeLessThan(1000)
    expect(parsed.a).toHaveLength(count)
    expect([parsed.a[0], parsed.a[count - 1]]).toEqual(['0', String(count - 1)])
  })

  test('fromEntries appends after the highest numeric key, like PHP', () => {
    expect(
      fromEntries([
        ['a[5]', 'x'],
        ['a[]', 'y'],
        ['b[]', '1'],
        ['b[0]', '2'],
        ['b[]', '3'],
        ['c[x]', '1'],
        ['c[]', '2'],
      ]),
    ).toEqual({ a: { 5: 'x', 6: 'y' }, b: ['2', '3'], c: { x: '1', 0: '2' } })
  })

  test('transformLeaves reaches lists nested in lists', () => {
    const upper = (_key: string, value: unknown) => (typeof value === 'string' ? value.toUpperCase() : value)
    expect(transformLeaves({ a: [['x', { b: 'y' }], 'z'] }, upper)).toEqual({ a: [['X', { b: 'Y' }], 'Z'] })
    const keys: string[] = []
    transformLeaves({ a: [['x']] }, (key, value) => (keys.push(key), value))
    expect(keys).toEqual(['a.0.0'])
  })

  test('sanitize drops __proto__/constructor/prototype from parsed JSON; isBlank follows Laravel', () => {
    const parsed = JSON.parse('{"a":{"__proto__":{"polluted":true},"b":1},"constructor":{"x":1}}') as unknown
    expect(sanitize(parsed)).toEqual({ a: { b: 1 } })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect([isBlank(null), isBlank(' '), isBlank([]), isBlank({}), isBlank(0), isBlank(false), isBlank('x')]).toEqual([
      true, true, true, true, false, false, false,
    ])
  })
})

describe('body parsing', () => {
  test('urlencoded bodies nest the PHP way; body wins over the query string', async () => {
    const request = await make('/x?page=2&name=query', {
      method: 'POST',
      body: 'name=body&user[email]=a%40b.c&ids[]=1&ids[]=2',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    })
    expect(request.all()).toEqual({ page: '2', name: 'body', user: { email: 'a@b.c' }, ids: ['1', '2'] })
    expect(request.query('name')).toBe('query')
    expect(request.input('user.email')).toBe('a@b.c')
    expect(request.input('ids.1')).toBe('2')
    expect(request.content()).toBe('name=body&user[email]=a%40b.c&ids[]=1&ids[]=2')
  })

  test('JSON bodies (including +json) are parsed; invalid JSON reads as empty input', async () => {
    expect((await json('{"a":{"b":[1,2]}}')).input('a.b.1')).toBe(2)
    const vendor = await make('/x', { method: 'PATCH', body: '{"ok":true}', headers: { 'content-type': 'application/vnd.api+json' } })
    expect(vendor.input('ok')).toBe(true)
    expect((await json('{not json')).all()).toEqual({})
    expect((await json('[{"id":1}]')).input('0.id')).toBe(1)
  })

  test('JSON bodies cannot pollute prototypes', async () => {
    const request = await json('{"__proto__":{"polluted":"yes"},"safe":1}')
    expect(request.all()).toEqual({ safe: 1 })
    expect((request.all() as Record<string, unknown>).polluted).toBeUndefined()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test('multipart fields nest and empty file inputs read as absent', async () => {
    const data = new FormData()
    data.append('title', 'Hello')
    data.append('meta[lang]', 'en')
    data.append('avatar', new File(['png-bytes'], 'me.png', { type: 'image/png' }))
    data.append('photos[]', new File(['a'], 'a.jpg', { type: 'image/jpeg' }))
    data.append('photos[]', new File(['b'], 'b.jpg', { type: 'image/jpeg' }))
    const request = await make('/upload', { method: 'POST', body: data })
    expect(request.input()).toEqual({ title: 'Hello', meta: { lang: 'en' } })
    expect(request.file('avatar')?.clientName).toBe('me.png')
    expect(request.file('photos.1')?.clientName).toBe('b.jpg')
    expect(request.file('photos')).toBeUndefined()
    expect(request.hasFile('photos')).toBe(true)
    expect(Object.keys(request.all())).toEqual(['title', 'meta', 'avatar', 'photos'])
  })

  test('an empty file input (filename="" and no bytes, as browsers send it) reads as absent', async () => {
    const boundary = 'XyZ'
    const body =
      `--${boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nHi\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename=""\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n\r\n--${boundary}--\r\n`
    const request = await make('/upload', {
      method: 'POST',
      body,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    })
    expect(request.all()).toEqual({ title: 'Hi' })
    expect([request.hasFile('avatar'), request.has('avatar'), request.file('avatar')]).toEqual([false, false, undefined])
  })

  test('GET bodies are ignored and load() only reads once', async () => {
    const request = new IncomingRequest(new Request('http://localhost/x?a=1'))
    expect(await request.load()).toBe(request)
    expect(request.load()).toBe(request.load())
    expect(request.all()).toEqual({ a: '1' })
  })
})

describe('method spoofing', () => {
  test('_method in the body, then the query, and X-HTTP-Method-Override on POST', async () => {
    expect((await form('_method=put&x=1')).method()).toBe('PUT')
    expect((await make('/x?_method=DELETE', { method: 'POST' })).method()).toBe('DELETE')
    const header = await make('/x', { method: 'POST', headers: { 'x-http-method-override': 'patch' } })
    expect(header.method()).toBe('PATCH')
    expect(header.isMethod('patch')).toBe(true)
  })

  test('only POST can be spoofed, and never to GET/HEAD or a non-word method', async () => {
    expect((await form('_method=PUT', 'PATCH')).method()).toBe('PATCH')
    expect((await form('_method=GET')).method()).toBe('POST')
    expect((await form('_method=PU T')).method()).toBe('POST')
  })
})

describe('the input API', () => {
  const request = () => json(JSON.stringify({ name: ' Ann ', age: '42abc', active: 'on', off: 'no', empty: '', list: [], nested: { a: 1, b: 2 } }))

  test('only/except/has/hasAny/missing/filled work with dotted keys', async () => {
    const r = await request()
    expect(r.only('name', 'nested.a', 'nope')).toEqual({ name: ' Ann ', nested: { a: 1 } })
    expect(r.only(['name'])).toEqual({ name: ' Ann ' })
    expect(r.except('nested.b', 'age', 'active', 'off', 'empty', 'list')).toEqual({ name: ' Ann ', nested: { a: 1 } })
    expect(r.input('nested')).toEqual({ a: 1, b: 2 })
    expect([r.has('name', 'nested.a'), r.has('name', 'nope'), r.hasAny('nope', 'age'), r.missing('nope')]).toEqual([true, false, true, true])
    expect([r.filled('name'), r.filled('empty'), r.filled('list'), r.filled('nope')]).toEqual([true, false, false, false])
  })

  test('boolean/integer/string casting and defaults', async () => {
    const r = await request()
    expect([r.boolean('active'), r.boolean('off'), r.boolean('nope'), r.boolean('nope', true)]).toEqual([true, false, false, true])
    expect([r.integer('age'), r.integer('name'), r.integer('nope', 7)]).toEqual([42, 0, 7])
    expect([r.string('nested.a').toString(), r.string('nope', 'x').toString()]).toEqual(['1', 'x'])
    expect(r.input('nope', 'fallback')).toBe('fallback')
  })

  test('merge() adds body values; transformInput() rewrites query and body leaves', async () => {
    const r = await make('/x?q= hi ', { method: 'POST', body: '{"a":{"b":" x "}}', headers: { 'content-type': 'application/json' } })
    r.merge(JSON.parse('{"extra":1,"__proto__":{"bad":1}}') as Record<string, unknown>)
    r.transformInput((key, value) => (typeof value === 'string' ? `${key}=${value.trim()}` : value))
    expect(r.all()).toEqual({ q: 'q=hi', a: { b: 'a.b=x' }, extra: 1 })
    expect(({} as Record<string, unknown>).bad).toBeUndefined()
  })
})

describe('URLs, headers and cookies', () => {
  test('url/fullUrl/path/is follow Laravel', async () => {
    const r = await make('/admin/posts/?page=2')
    expect(r.url()).toBe('http://localhost/admin/posts')
    expect(r.fullUrl()).toBe('http://localhost/admin/posts?page=2')
    expect(r.path()).toBe('admin/posts')
    expect((await make('/')).path()).toBe('/')
    expect([r.is('admin/*'), r.is('/admin/posts'), r.is('blog/*')]).toEqual([true, true, false])
    expect(r.secure()).toBe(false)
  })

  test('expectsJson/wantsJson/ajax and bearerToken', async () => {
    const accept = (value: string, extra: Record<string, string> = {}) => make('/x', { headers: { accept: value, ...extra } })
    expect((await accept('application/json')).expectsJson()).toBe(true)
    expect((await accept('text/html, application/json')).expectsJson()).toBe(false)
    expect((await accept('*/*', { 'x-requested-with': 'XMLHttpRequest' })).expectsJson()).toBe(true)
    expect((await accept('text/html', { 'x-requested-with': 'XMLHttpRequest' })).expectsJson()).toBe(false)
    const bearer = await make('/x', { headers: { authorization: 'Bearer abc.def' } })
    expect(bearer.bearerToken()).toBe('abc.def')
    expect((await make('/x')).bearerToken()).toBeUndefined()
    expect(bearer.header('x-missing', 'default')).toBe('default')
  })

  test('cookies are parsed and decoded; setCookies() replaces them', async () => {
    const r = await make('/x', { headers: { cookie: 'a=1; b=hello%20world; c="quoted"; a=2' } })
    expect(r.cookies()).toEqual({ a: '1', b: 'hello world', c: 'quoted' })
    expect(r.cookie('b')).toBe('hello world')
    r.setCookies({ a: 'decrypted' })
    expect([r.cookie('a'), r.cookie('b')]).toEqual(['decrypted', undefined])
  })
})

describe('a request from a source', () => {
  /** A source that isn't a web Request: what Node's server hands the kernel. */
  function nodeLike(method: string, target: string, headers: Record<string, string>, body?: string, web?: () => Request) {
    const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))
    const calls = { web: 0 }
    const source: RequestSource = {
      scheme: 'http',
      method,
      target,
      host: lower.host ?? 'localhost',
      header: (name) => lower[name.toLowerCase()] ?? null,
      headers: () => Object.entries(lower),
      body: () => (body === undefined ? null : new Response(body).body),
      signal: () => new AbortController().signal,
      clientAddress: () => '10.0.0.1',
      toWeb: () => {
        calls.web++
        if (web === undefined) throw new Error('toWeb() was called')
        return web()
      },
    }
    return { source, calls }
  }

  test('it reads the method, path, query, headers, cookies, address and a JSON body without a web Request', async () => {
    const { source, calls } = nodeLike('POST', '/posts/1?draft=yes', { Host: 'example.test', 'Content-Type': 'application/json', Cookie: 'theme=dark', 'X-A': '1' }, '{"title":"Hi"}')
    const request = await new IncomingRequest(source).load()
    expect(request.method()).toBe('POST')
    expect(request.path()).toBe('posts/1')
    expect(request.fullUrl()).toBe('http://example.test/posts/1?draft=yes')
    expect(request.query('draft')).toBe('yes')
    expect(request.header('x-a')).toBe('1')
    expect(request.cookie('theme')).toBe('dark')
    expect(request.ip()).toBe('10.0.0.1')
    expect(request.input('title')).toBe('Hi')
    expect(request.source).toBe(source)
    expect(calls.web).toBe(0)
  })

  test('a target such as //evil.com/x stays on the request\'s own host', () => {
    const { source } = nodeLike('GET', '//evil.com/x', { Host: 'example.test' })
    expect(new IncomingRequest(source).fullUrl()).toBe('http://example.test//evil.com/x')
  })

  test('raw is made once, the first time it is read', () => {
    const { source, calls } = nodeLike('GET', '/', {}, undefined, () => new Request('http://localhost/'))
    const request = new IncomingRequest(source)
    expect(calls.web).toBe(0)
    expect(request.raw).toBe(request.raw)
    expect(calls.web).toBe(1)
  })

  test('raw after load() read the body gives the same bytes on every source, and aborts with the request', async () => {
    const neverEnds = () =>
      new Request('http://localhost/api', { method: 'POST', body: new ReadableStream({ pull: () => new Promise(() => undefined) }), duplex: 'half' } as RequestInit)
    const { source } = nodeLike('POST', '/api', { 'Content-Type': 'application/json' }, '{"a":1}', neverEnds)
    const fromNode = await new IncomingRequest(source).load()
    const client = new AbortController()
    const fromWeb = await make('/api', { method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' }, signal: client.signal })
    for (const request of [fromNode, fromWeb]) {
      const outcome = await Promise.race([request.raw.text(), new Promise((resolve) => setTimeout(() => resolve('hung'), 1000))])
      expect(outcome).toBe('{"a":1}')
    }
    expect(fromWeb.raw.signal.aborted).toBe(false)
    client.abort()
    expect(fromWeb.raw.signal.aborted).toBe(true)
  })

  test("load() leaves a body it doesn't parse unread, so raw is the one reader", async () => {
    for (const type of ['application/octet-stream', 'text/plain', 'application/xml', '']) {
      let reads = 0
      const { source } = nodeLike('POST', '/hook', type === '' ? {} : { 'Content-Type': type }, 'payload', () => new Request('http://localhost/hook', { method: 'POST', body: 'payload' }))
      const body = source.body
      source.body = () => {
        reads++
        return body()
      }
      const request = await new IncomingRequest(source).load()
      expect(reads).toBe(0)
      expect(await request.raw.text()).toBe('payload')
    }
  })
})
