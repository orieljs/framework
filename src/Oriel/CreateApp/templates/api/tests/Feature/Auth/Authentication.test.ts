import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('new users can register and get a token that works', async () => {
  const response = await t.post('/api/register', {
    name: 'Test User',
    email: 'test@example.com',
    password: 'password',
    password_confirmation: 'password',
  })

  response.assertCreated().assertJsonPath('user.email', 'test@example.com').assertJsonMissingPath('user.password')
  const token = response.json<string>('token')
  ;(await t.withToken(token).get('/api/user')).assertOk().assertJsonPath('email', 'test@example.com')
})

test('registration errors are JSON, whatever the Accept header', async () => {
  const response = await t.post('/api/register', { email: 'Not An Email' })

  response.assertUnprocessable().assertJsonValidationErrors(['name', 'email', 'password'])
})

test('users can log in with their credentials and get a token', async () => {
  const user = await User.factory().create()

  const response = await t.post('/api/login', { email: user.email, password: 'password' })

  response.assertOk()
  ;(await t.withToken(response.json<string>('token')).get('/api/user')).assertOk().assertJsonPath('id', user.id)
})

test('a wrong password is a 422 with the credentials error on email', async () => {
  const user = await User.factory().create()

  const response = await t.post('/api/login', { email: user.email, password: 'wrong-password' })

  response.assertUnprocessable().assertJsonPath('errors.email.0', 'These credentials do not match our records.')
})

test('five failed logins lock the email out', async () => {
  const user = await User.factory().create()
  for (let i = 0; i < 5; i++) (await t.post('/api/login', { email: user.email, password: 'wrong-password' })).assertUnprocessable()

  const response = await t.post('/api/login', { email: user.email, password: 'password' })

  response.assertUnprocessable()
  expect(response.json<string>('errors.email.0')).toMatch(/^Too many login attempts\. Please try again in \d+ seconds\.$/)
})

test('logout revokes the token it was made with', async () => {
  const user = await User.factory().create()
  const token = (await user.createToken('api')).plainTextToken

  ;(await t.withToken(token).post('/api/logout')).assertNoContent()

  ;(await t.withToken(token).get('/api/user')).assertUnauthorized().assertExactJson({ message: 'Unauthenticated.' })
})

test('/api/user without a token is a 401 JSON, with no Accept header', async () => {
  const response = await t.get('/api/user')

  response.assertUnauthorized().assertHeader('content-type', 'application/json').assertExactJson({ message: 'Unauthenticated.' })
})

test('the API sets no session cookie', async () => {
  const response = await t.post('/api/login', { email: 'nobody@example.com', password: 'password' })

  expect(response.headers.get('set-cookie')).toBeNull()
})

test('the auth endpoints are throttled: 60 requests a minute', async () => {
  for (let i = 0; i < 60; i++) (await t.post('/api/forgot-password', {})).assertUnprocessable()

  const response = await t.post('/api/forgot-password', {})

  response.assertTooManyRequests().assertHeader('Retry-After').assertExactJson({ message: 'Too Many Attempts.' })
})
