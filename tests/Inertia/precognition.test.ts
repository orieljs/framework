import { Application, defaultProviders, type ErrorHandler } from '@orieljs/framework'
import { ExceptionHandler } from '@orieljs/framework/contracts'
import { InertiaServiceProvider } from '@orieljs/inertia'
import { TestCase } from '@orieljs/framework/testing'
import { HttpResponse } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { PrecognitionPassed } from '../../src/Oriel/Inertia/HandlePrecognitiveRequests'
import { StoreUserRequest } from './fixtures/app/app/Http/Requests/StoreUserRequest'
import { HandleInertiaRequests } from './fixtures/app/app/Http/Middleware/HandleInertiaRequests'
import { ran } from './fixtures/app/app/precognitionLog'
import { FIXTURE, inertiaHeaders } from './support/InertiaTest'

/** The fixture app with the precognition routes, HandleInertiaRequests on `web`. */
class PrecognitionTest extends TestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication() {
    const inertia = defaultProviders().includes(InertiaServiceProvider) ? [] : [InertiaServiceProvider]
    return Application.configure({ basePath: FIXTURE })
      .withRouting({ web: 'routes/precognition.ts' })
      .withMiddleware((middleware) => middleware.web({ append: [HandleInertiaRequests] }))
      .withProviders(inertia)
      .create()
  }
}

const t = PrecognitionTest.boot()
beforeEach(() => {
  ran.length = 0
  StoreUserRequest.allowed = true
})

/** The headers laravel-precognition's client sends (Inertia's useForm().validate() and <Form>). */
const precognitive = (only?: string) => ({ Precognition: 'true', Accept: 'application/json', ...(only === undefined ? {} : { 'Precognition-Validate-Only': only }) })

describe('a precognitive request', () => {
  test('that passes validation answers 204 with Precognition-Success, and the action never runs', async () => {
    const response = await t.post('/users', { name: 'Ada', email: 'ada@example.com' }, precognitive())
    response.assertStatus(204).assertHeader('Precognition', 'true').assertHeader('Precognition-Success', 'true')
    expect(response.headers.get('Vary')).toContain('Precognition')
    expect(response.content).toBe('')
    expect(ran).toEqual([])
  })

  test("that fails answers 422 with the errors, as JSON, marked Precognition", async () => {
    const response = await t.post('/users', { name: 'A', email: 'nope' }, precognitive())
    response.assertStatus(422).assertHeader('Precognition', 'true')
    expect(response.headers.get('Vary')).toContain('Precognition')
    expect((response.json() as { errors: Record<string, string[]> }).errors).toEqual({
      name: ['The name field must be at least 3 characters.'],
      email: ['The email field must be a valid email address.'],
    })
    expect(ran).toEqual([])
  })

  test('Precognition-Validate-Only checks only the fields it names', async () => {
    ;(await t.post('/users', { name: 'Ada', email: 'nope' }, precognitive('name'))).assertStatus(204)
    const both = await t.post('/users', { name: 'A', email: 'nope' }, precognitive('name,email'))
    expect(Object.keys((both.json() as { errors: Record<string, string[]> }).errors)).toEqual(['name', 'email'])
    expect(ran).toEqual([])
  })

  test('a * in the header matches the concrete rules under it', async () => {
    const response = await t.post('/orders', { items: [{}, {}] }, precognitive('items.*.name'))
    response.assertStatus(422)
    expect((response.json() as { errors: Record<string, string[]> }).errors).toEqual({
      'items.0.name': ['The items.0.name field is required.'],
      'items.1.name': ['The items.1.name field is required.'],
    })
    expect(ran).toEqual([])
  })

  test('and a rule with the same *', async () => {
    const response = await t.post('/line-items', { items: [{ name: 'Pen' }, { qty: 1 }] }, precognitive('items.*.name'))
    response.assertStatus(422)
    expect(Object.keys((response.json() as { errors: Record<string, string[]> }).errors)).toEqual(['items.1.name'])
  })

  test('a concrete field still skips a wildcard rule', async () => {
    ;(await t.post('/line-items', { items: [{ qty: 1 }] }, precognitive('items.0.name'))).assertStatus(204)
  })

  test("request().validate() is precognitive too, and the FormRequest's authorize() still decides (403)", async () => {
    ;(await t.post('/inline', { title: 'Hello' }, precognitive())).assertStatus(204)
    ;(await t.post('/inline', { title: 'Hi' }, precognitive('title'))).assertStatus(422)
    StoreUserRequest.allowed = false
    const forbidden = await t.post('/users', { name: 'Ada', email: 'ada@example.com' }, precognitive())
    forbidden.assertStatus(403).assertHeader('Precognition', 'true')
    expect(forbidden.headers.get('Vary')).toContain('Precognition')
    expect(ran).toEqual([])
  })

  test('a GET route with nothing to validate answers 204; any other route that ends without validating is an error', async () => {
    ;(await t.get('/search', precognitive())).assertStatus(204).assertHeader('Precognition-Success', 'true')
    const reported: unknown[] = []
    ;(t.app.make(ExceptionHandler) as ErrorHandler).reportUsing((error: unknown) => void reported.push(error))
    const careless = await t.post('/careless', {}, precognitive())
    // Marked Precognition like any other precognitive answer, so the client shows this error, not a missing middleware.
    careless.assertStatus(500).assertHeader('Precognition', 'true')
    expect(careless.headers.get('Vary')).toContain('Precognition')
    expect(reported.map((error) => (error as Error).message)).toEqual([
      'The precognitive POST /careless request reached the end of its action without validating: a precognitive route must validate (a FormRequest or request().validate()) before it changes anything.',
    ])
    expect(ran).toEqual(['search', 'careless'])
  })

  test("that a middleware redirects gets the redirect, marked Precognition, and nothing is reported", async () => {
    const reported: unknown[] = []
    ;(t.app.make(ExceptionHandler) as ErrorHandler).reportUsing((error: unknown) => void reported.push(error))
    const response = await t.post('/guests', { title: 'x' }, precognitive())
    response.assertRedirect('/').assertHeader('Precognition', 'true')
    expect(response.headers.get('Vary')).toContain('Precognition')
    expect(reported).toEqual([])
    expect(ran).toEqual([])
  })
})

describe('the middleware', () => {
  test('lets other requests through, adding Precognition to Vary (beside X-Inertia)', async () => {
    const response = await t.post('/users', { name: 'Ada', email: 'ada@example.com' })
    response.assertRedirect('/')
    expect(ran).toEqual(['users:Ada'])
    const page = await t.withHeaders(inertiaHeaders()).get('/')
    page.assertOk()
    expect(page.headers.get('Vary')).toBe('Precognition, X-Inertia')
  })

  test('isPrecognitive() tells an action it is running for a precognitive request', async () => {
    ;(await t.post('/peek', { title: 'x' }, precognitive())).assertStatus(204)
    ;(await t.post('/peek', { title: 'x' })).assertOk()
    expect(ran).toEqual(['peek:true', 'peek:false'])
  })

  test('a route without it runs the action for a precognitive request: the client gets no Precognition header', async () => {
    const response = await t.post('/unguarded', { title: 'x' }, precognitive())
    response.assertOk()
    expect(response.headers.get('Precognition')).toBeNull()
    expect(ran).toEqual(['unguarded'])
  })
})

test("a passed precognitive request's 204 is an HttpResponse", () => {
  const response = new PrecognitionPassed().toResponse()
  expect(response).toBeInstanceOf(HttpResponse)
  expect([response.status, response.headers.get('precognition-success')]).toEqual([204, 'true'])
})
