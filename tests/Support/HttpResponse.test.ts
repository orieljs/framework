import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HttpResponse, ResponseHeaders, type ResponseContent } from '@orieljs/support'
import { afterAll, describe, expect, test } from 'vitest'

const stream = (...chunks: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const tempFile = (text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-response-'))
  dirs.push(dir)
  const file = join(dir, 'body.txt')
  writeFileSync(file, text)
  return file
}

describe('HttpResponse', () => {
  test('defaults: 200, no text, empty headers, ok', () => {
    const response = new HttpResponse()
    expect(response.status).toBe(200)
    expect(response.statusText).toBe('')
    expect(response.ok).toBe(true)
    expect(response.content).toBeNull()
    expect(response.body).toBeNull()
    expect(response.headers).toBeInstanceOf(ResponseHeaders)
    expect(new HttpResponse('x', { status: 404 }).ok).toBe(false)
  })

  test("a statusText a server can't send is refused, as a web Response refuses it", () => {
    expect(() => new HttpResponse('x', { statusText: 'Bien sûr' })).not.toThrow()
    expect(() => new HttpResponse('x', { statusText: 'Ō' })).toThrow(TypeError)
    expect(() => new HttpResponse('x', { statusText: 'a\nb' })).toThrow(TypeError)
  })

  test('a status outside 200–599 is refused, as a web Response refuses it', () => {
    expect(() => new HttpResponse(null, { status: 99 })).toThrow(RangeError)
    expect(() => new HttpResponse(null, { status: 600 })).toThrow(RangeError)
  })

  test('each content kind reads back as text', async () => {
    const file = tempFile('from a file')
    const kinds: Array<[ResponseContent, string]> = [
      ['a string', 'a string'],
      [new TextEncoder().encode('bytes'), 'bytes'],
      [stream('a ', 'stream'), 'a stream'],
      [{ kind: 'file', path: file, size: 11 }, 'from a file'],
      [{ kind: 'file', path: file, size: 4, start: 5, end: 8 }, 'a fi'],
      [null, ''],
    ]
    for (const [content, text] of kinds) expect(await new HttpResponse(content).text()).toBe(text)
  })

  test('json() and arrayBuffer() read the body', async () => {
    expect(await new HttpResponse('{"a":1}').json()).toEqual({ a: 1 })
    expect(new TextDecoder().decode(await new HttpResponse(stream('xy')).arrayBuffer())).toBe('xy')
  })

  test('body is made once, from then on it is the content, and reading it through uses it', async () => {
    const response = new HttpResponse('hello')
    const body = response.body
    expect(body).toBeInstanceOf(ReadableStream)
    expect(response.body).toBe(body)
    expect(response.content).toBe(body)
    expect(response.bodyUsed).toBe(false)
    expect(await new Response(body).text()).toBe('hello')
    expect(response.bodyUsed).toBe(true)
  })

  test('a body read twice is refused, as a web Response refuses it', async () => {
    const response = new HttpResponse('once')
    await response.text()
    expect(response.bodyUsed).toBe(true)
    await expect(response.text()).rejects.toThrow(TypeError)
  })

  test('clone() leaves both readable, a stream included', async () => {
    const response = new HttpResponse(stream('a', 'b'), { status: 201, headers: { 'x-a': '1' } })
    const copy = response.clone()
    expect(copy.status).toBe(201)
    expect(copy.headers.get('x-a')).toBe('1')
    expect(copy.headers).not.toBe(response.headers)
    expect(await copy.text()).toBe('ab')
    expect(await response.text()).toBe('ab')
  })

  test('toWeb() and from() keep status, statusText, headers (each cookie apart) and the body', async () => {
    const response = new HttpResponse('body', { status: 418, statusText: 'Teapot', headers: { 'content-type': 'text/plain' } })
    response.headers.append('set-cookie', 'a=1')
    response.headers.append('set-cookie', 'b=2')
    const web = response.toWeb()
    expect(web).toBeInstanceOf(Response)
    expect([web.status, web.statusText]).toEqual([418, 'Teapot'])
    expect(web.headers.get('content-type')).toBe('text/plain')
    expect(web.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    const back = HttpResponse.from(web)
    expect([back.status, back.statusText, back.headers.get('content-type')]).toEqual([418, 'Teapot', 'text/plain'])
    expect(back.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(await back.text()).toBe('body')
  })

  test('toWeb() of a 204 or 304 has no body, even with content', () => {
    expect(new HttpResponse('ignored', { status: 204 }).toWeb().body).toBeNull()
    expect(new HttpResponse('ignored', { status: 304 }).toWeb().body).toBeNull()
  })

  test('toWeb() of a file streams the file', async () => {
    const file = tempFile('file body')
    expect(await new HttpResponse({ kind: 'file', path: file, size: 9 }).toWeb().text()).toBe('file body')
  })

  test('from() an HttpResponse is the same object', () => {
    const response = new HttpResponse('x')
    expect(HttpResponse.from(response)).toBe(response)
  })

  test('it reads as a web Response made by the app: type, url, redirected, bytes(), blob(), formData()', async () => {
    const response = new HttpResponse('a=1&b=two', { headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect([response.type, response.url, response.redirected]).toEqual(['default', '', false])
    expect([...(await response.clone().formData()).entries()]).toEqual([['a', '1'], ['b', 'two']])
    const blob = await response.clone().blob()
    // Bun adds a charset to a Blob's type (application/x-www-form-urlencoded;charset=UTF-8); Node keeps it as given.
    expect(blob.type.startsWith('application/x-www-form-urlencoded')).toBe(true)
    expect(await blob.text()).toBe('a=1&b=two')
    expect(new TextDecoder().decode(await response.bytes())).toBe('a=1&b=two')
  })

  test('isResponse knows both kinds, and nothing else', () => {
    expect(HttpResponse.isResponse(new HttpResponse())).toBe(true)
    expect(HttpResponse.isResponse(new Response())).toBe(true)
    expect(HttpResponse.isResponse({ status: 200, headers: new Headers() })).toBe(false)
    expect(HttpResponse.isResponse(null)).toBe(false)
  })
})
