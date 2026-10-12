import { HttpRequest } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { IncomingRequest, request } from '@orieljs/http'
import { Stringable } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

const form = (body: string) =>
  new IncomingRequest(new Request('http://localhost/search?page=2', { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).load()

describe("request().string(): the input as a Stringable (Laravel's string() and str())", () => {
  test('wraps the value, so the Str helpers chain on it', async () => {
    const r = await form('q=+Caf%C3%A9+cr%C3%A8me+&tags=a,b&nested[name]=Ada')
    expect(r.string('q')).toBeInstanceOf(Stringable)
    expect(r.string('q').trim().slug().toString()).toBe('cafe-creme')
    expect(r.string('tags').explode(',').all()).toEqual(['a', 'b'])
    expect(r.string('nested.name').upper().toString()).toBe('ADA')
    expect(r.string('page').toInteger()).toBe(2)
    expect(r.str('q').trim().toString()).toBe('Café crème')
  })

  test('a missing (or null) value is the default, an empty string unless given', async () => {
    const r = await form('q=')
    expect(r.string('missing').toString()).toBe('')
    expect(r.string('missing', 'all').toString()).toBe('all')
    expect(r.string('q').isEmpty()).toBe(true)
  })

  test('request() is the current request, so request().string() works in controllers', async () => {
    const scope = new Container().createScope()
    scope.instance(HttpRequest, await form('q=Ada'))
    scope.run(() => {
      expect(request().string('q').lower().toString()).toBe('ada')
    })
  })
})
