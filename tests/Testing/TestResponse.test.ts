import { AssertionError } from 'node:assert'
import { TestResponse } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'

const html = (body: string, status = 200, headers: Record<string, string> = {}) =>
  TestResponse.from(new Response(body, { status, headers: { 'content-type': 'text/html', ...headers } }), {
    request: new Request('http://localhost/posts/1'),
  })
const json = (data: unknown, status = 200) =>
  TestResponse.from(new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }))
const redirect = (location: string, status = 302) =>
  TestResponse.from(new Response(null, { status, headers: { Location: location } }), { request: new Request('http://localhost/posts/1') })

describe('status', () => {
  test('assertStatus and the named shortcuts', async () => {
    const response = await html('ok')
    expect(response.assertStatus(200).assertOk().assertSuccessful()).toBe(response)
    expect(() => response.assertCreated()).toThrow(AssertionError)
    expect(() => response.assertNotFound()).toThrow('Expected response status code [404] but received 200.')
    for (const [status, method] of [
      [201, 'assertCreated'], [202, 'assertAccepted'], [301, 'assertMovedPermanently'], [302, 'assertFound'],
      [400, 'assertBadRequest'], [401, 'assertUnauthorized'], [402, 'assertPaymentRequired'], [403, 'assertForbidden'],
      [404, 'assertNotFound'], [405, 'assertMethodNotAllowed'], [409, 'assertConflict'], [410, 'assertGone'],
      [422, 'assertUnprocessable'], [429, 'assertTooManyRequests'], [500, 'assertInternalServerError'], [503, 'assertServiceUnavailable'],
    ] as const) {
      const r = await html('', status)
      expect(() => r[method]()).not.toThrow()
    }
    ;(await html('', 404)).assertClientError()
    ;(await html('', 502)).assertServerError()
  })

  test('status failures include the body, or the rendered exception', async () => {
    const response = await html('<h1>Server Error</h1>', 500)
    expect(() => response.assertOk()).toThrow('<h1>Server Error</h1>')
    const withError = new TestResponse(new Response('x', { status: 500 }), 'x', { exception: new Error('database is down') })
    expect(() => withError.assertOk()).toThrow('The following exception occurred during the request')
    expect(() => withError.assertOk()).toThrow('database is down')
    expect(withError.exception).toBeInstanceOf(Error)
  })

  test('assertNoContent needs an empty body', async () => {
    ;(await TestResponse.from(new Response(null, { status: 204 }))).assertNoContent()
    expect(() => new TestResponse(new Response('x', { status: 200 }), 'x').assertNoContent(200)).toThrow('Response content is not empty.')
  })
})

describe('redirects and headers', () => {
  test('assertRedirect compares relative and absolute locations', async () => {
    const response = await redirect('http://localhost/login')
    response.assertRedirect().assertRedirect('/login').assertRedirect('http://localhost/login').assertLocation('/login')
    expect(() => response.assertRedirect('/home')).toThrow('[http://localhost/login] equals [http://localhost/home]')
    expect(() => (response as TestResponse).assertRedirectContains('log')).not.toThrow()
    await expect(html('x').then((r) => r.assertRedirect())).rejects.toThrow('Expected response status code [201, 301, 302, 303, 307, 308] but received 200.')
  })

  test('assertHeader, assertHeaderMissing, assertDownload', async () => {
    const response = await html('x', 200, { 'X-Frame-Options': 'DENY', 'Content-Disposition': 'attachment; filename="report.csv"' })
    response.assertHeader('x-frame-options').assertHeader('X-Frame-Options', 'DENY').assertHeaderMissing('X-Other').assertDownload().assertDownload('report.csv')
    expect(() => response.assertHeader('X-Frame-Options', 'SAMEORIGIN')).toThrow('value [DENY] does not match [SAMEORIGIN]')
    expect(() => response.assertHeader('X-Missing')).toThrow('Header [X-Missing] not present on response.')
    expect(() => response.assertHeaderMissing('X-Frame-Options')).toThrow('Unexpected header [X-Frame-Options]')
  })
})

describe('content', () => {
  test('assertSee escapes the value by default, like Laravel', async () => {
    const response = await html('<p>Tom &amp; Jerry</p><p>second</p>')
    response.assertSee('Tom & Jerry').assertSee(['Tom', 'second']).assertSee('<p>Tom', false).assertDontSee('Spike')
    expect(() => response.assertSee('<p>Tom')).toThrow('Failed asserting that the response contains [&lt;p&gt;Tom]')
    expect(() => response.assertDontSee('Jerry')).toThrow('does not contain [Jerry]')
  })

  test('assertSeeText ignores tags; in-order variants check order', async () => {
    const response = await html('<h1>One</h1><b>Two</b> Three')
    response.assertSeeText('OneTwo Three').assertDontSeeText('<h1>').assertSeeInOrder(['One', 'Two', 'Three']).assertSeeTextInOrder(['One', 'Three'])
    expect(() => response.assertSeeInOrder(['Two', 'One'])).toThrow('in that order')
    response.assertContent('<h1>One</h1><b>Two</b> Three')
  })
})

describe('JSON', () => {
  const body = { data: [{ id: 1, name: 'Ann', tags: ['a'] }, { id: 2, name: 'Bo', tags: [] }], meta: { total: 2 }, ok: true }

  test('json() decodes once and reads dot paths', async () => {
    const response = await json(body)
    expect(response.json()).toEqual(body)
    expect(response.json('data.1.name')).toBe('Bo')
    expect(() => new TestResponse(new Response('nope'), 'nope').json()).toThrow('Invalid JSON was returned from the route.')
  })

  test('assertJson is a subset match; assertExactJson ignores key order only', async () => {
    const response = await json(body)
    response.assertJson({ meta: { total: 2 } }).assertJson({ data: [{ id: 1 }] })
    expect(() => response.assertJson({ meta: { total: 3 } })).toThrow('Unable to find the expected JSON subset')
    response.assertExactJson({ ok: true, meta: { total: 2 }, data: body.data })
    expect(() => response.assertExactJson({ ok: true })).toThrow('matches exactly')
  })

  test('assertJson(callback) runs fluent assertions and checks an object root', async () => {
    const response = await json({ data: [1], meta: { total: 2 } })
    expect(() => response.assertJson((j) => j.has('data'))).toThrow('Unexpected properties were found on the root level.')
    expect(response.assertJson((j) => j.has('data').etc())).toBe(response)
    response.assertJson((j) => j.has('data').has('meta'))
  })

  test('assertJson(callback) does not require every element of an array root to be checked', async () => {
    ;(await json([{ id: 1 }, { id: 2 }])).assertJson((j) => j.has(2))
  })

  test('assertJsonPath compares strictly or runs a predicate', async () => {
    const response = await json(body)
    response.assertJsonPath('data.0.name', 'Ann').assertJsonPath('meta', { total: 2 }).assertJsonPath('data', (d: unknown[]) => d.length === 2)
    expect(() => response.assertJsonPath('data.0.id', '1')).toThrow('equals "1" (got 1)')
    expect(() => response.assertJsonPath('data.9', 1)).toThrow('has the path [data.9]')
    response.assertJsonMissingPath('data.9').assertJsonMissingPath('meta.page')
    expect(() => response.assertJsonMissingPath('meta.total')).toThrow()
  })

  test('assertJsonFragment and assertJsonMissing search the whole tree', async () => {
    const response = await json(body)
    response.assertJsonFragment({ name: 'Bo' }).assertJsonFragment({ id: 2, name: 'Bo' })
    expect(() => response.assertJsonFragment({ name: 'Cy' })).toThrow('Unable to find JSON fragment {"name":"Cy"}')
    response.assertJsonMissing({ name: 'Cy' }).assertJsonMissing({ id: 1, name: 'Cy' })
    expect(() => response.assertJsonMissing({ name: 'Ann' })).toThrow('Found unexpected JSON fragment')
  })

  test('assertJsonStructure with nested keys and the * wildcard', async () => {
    const response = await json(body)
    response.assertJsonStructure().assertJsonStructure(['data', 'meta', { meta: ['total'] }]).assertJsonStructure({ data: { '*': ['id', 'name', 'tags'] } })
    expect(() => response.assertJsonStructure({ data: { '*': ['email'] } })).toThrow('has the key [data.0.email]')
    expect(() => response.assertJsonStructure(['links'])).toThrow('has the key [links]')
    ;(await json([{ id: 1 }])).assertJsonStructure({ '*': ['id'] })
  })

  test('assertJsonCount for the root or a key', async () => {
    const response = await json(body)
    response.assertJsonCount(3).assertJsonCount(2, 'data').assertJsonCount(1, 'data.0.tags')
    expect(() => response.assertJsonCount(5, 'data')).toThrow('[data] count matched the expected 5 (got 2)')
  })
})
