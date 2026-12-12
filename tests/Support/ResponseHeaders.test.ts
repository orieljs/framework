import { ResponseHeaders } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

describe('ResponseHeaders', () => {
  test("a value a server can't send is refused when it's set, as web Headers refuses it", () => {
    const headers = new ResponseHeaders()
    expect(() => headers.set('Location', '/tags/日本')).toThrow(TypeError)
    expect(() => headers.append('X-A', 'a\u0001b')).toThrow(TypeError)
    expect(() => new ResponseHeaders({ 'X-B': 'snow ☃' })).toThrow(TypeError)
    headers.set('X-Latin', 'café')
    headers.set('X-Tab', 'a\tb')
    expect(headers.get('x-latin')).toBe('café')
    expect(headers.get('x-tab')).toBe('a\tb')
  })

  test('names are case-insensitive', () => {
    const headers = new ResponseHeaders()
    headers.set('X-A', '1')
    expect(headers.get('x-a')).toBe('1')
    expect(headers.has('X-a')).toBe(true)
    headers.delete('x-A')
    expect(headers.has('x-a')).toBe(false)
    expect(headers.get('x-a')).toBeNull()
  })

  test('set replaces, append adds, get joins as web Headers does', () => {
    const headers = new ResponseHeaders({ Vary: 'Accept' })
    headers.append('vary', 'Cookie')
    expect(headers.get('Vary')).toBe('Accept, Cookie')
    headers.set('VARY', 'Origin')
    expect(headers.get('vary')).toBe('Origin')
  })

  test('each Set-Cookie stays its own', () => {
    const headers = new ResponseHeaders()
    headers.append('Set-Cookie', 'a=1; Path=/')
    headers.append('set-cookie', 'b=2; Expires=Wed, 21 Oct 2026 07:28:00 GMT')
    expect(headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Expires=Wed, 21 Oct 2026 07:28:00 GMT'])
    expect([...headers].filter(([name]) => name === 'set-cookie')).toHaveLength(2)
  })

  test('it is made from web Headers, pairs, a record or another ResponseHeaders, keeping cookies apart', () => {
    const web = new Headers({ 'Content-Type': 'text/plain' })
    web.append('Set-Cookie', 'a=1')
    web.append('Set-Cookie', 'b=2')
    for (const init of [web, [['content-type', 'text/plain'], ['set-cookie', 'a=1'], ['set-cookie', 'b=2']] as [string, string][], new ResponseHeaders(web)]) {
      const headers = new ResponseHeaders(init)
      expect(headers.get('content-type')).toBe('text/plain')
      expect(headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    }
    expect(new ResponseHeaders({ 'X-Y': 'z' }).get('x-y')).toBe('z')
  })

  test('it passes as HeadersInit to a web Response, cookies kept apart', () => {
    const headers = new ResponseHeaders({ 'content-type': 'text/plain' })
    headers.append('set-cookie', 'a=1')
    headers.append('set-cookie', 'b=2')
    // A web Response takes any iterable of pairs at run time; its HeadersInit type names only arrays and records.
    const response = new Response('x', { headers: headers as unknown as ConstructorParameters<typeof Headers>[0] })
    expect(response.headers.get('content-type')).toBe('text/plain')
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
  })

  test('forEach, entries, keys and values go by name in order, as web Headers', () => {
    const headers = new ResponseHeaders({ b: '2', a: '1' })
    const seen: string[] = []
    headers.forEach((value, name, self) => {
      expect(self).toBe(headers)
      seen.push(`${name}=${value}`)
    })
    expect(seen).toEqual(['a=1', 'b=2'])
    expect([...headers.keys()]).toEqual(['a', 'b'])
    expect([...headers.values()]).toEqual(['1', '2'])
    expect([...headers.entries()]).toEqual([['a', '1'], ['b', '2']])
  })

  test('a value is trimmed, and a name or value that could split the header is refused', () => {
    const headers = new ResponseHeaders()
    headers.set('x-a', '  1 ')
    expect(headers.get('x-a')).toBe('1')
    expect(() => headers.set('x-b', 'a\r\nInjected: yes')).toThrow(TypeError)
    expect(() => headers.set('bad name', '1')).toThrow(TypeError)
  })
})
