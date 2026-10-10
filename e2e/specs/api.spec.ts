import { expect, test, type APIRequestContext } from '@playwright/test'
import { MAIL_SUBJECTS } from '../contract'
import { mailLink, uniqueEmail } from '../support/mail'

async function register(request: APIRequestContext, email = uniqueEmail('api')) {
  const response = await request.post('/api/register', {
    data: { name: 'API User', email, password: 'password', password_confirmation: 'password' },
  })
  expect(response.status()).toBe(201)
  const body = (await response.json()) as { user: { email: string }; token: string }
  return { email, token: body.token, user: body.user }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

/** The token in the reset mail's link (/reset-password/{token}?email=...); the app's folder comes from playwright.config.ts. */
async function resetToken(email: string): Promise<string> {
  const url = await mailLink(test.info().project.metadata.dir as string, email, MAIL_SUBJECTS.resetPassword, '/reset-password/')
  return decodeURIComponent(new URL(url).pathname.split('/').pop()!)
}

test('register gives 201 with a token, and /api/user works with it', async ({ request }) => {
  const { email, token, user } = await register(request)
  expect(user.email).toBe(email)
  expect(user).not.toHaveProperty('password')

  const me = await request.get('/api/user', { headers: bearer(token) })
  expect(me.status()).toBe(200)
  expect(await me.json()).toMatchObject({ email, name: 'API User' })
})

test('logout gives 204, and the same token then gets a 401 JSON', async ({ request }) => {
  const { token } = await register(request)

  expect((await request.post('/api/logout', { headers: bearer(token) })).status()).toBe(204)

  const after = await request.get('/api/user', { headers: bearer(token) })
  expect(after.status()).toBe(401)
  expect(after.headers()['content-type']).toContain('application/json')
  expect(await after.json()).toEqual({ message: 'Unauthenticated.' })
})

test('a bad login gives 422 JSON with errors.email', async ({ request }) => {
  const { email } = await register(request)

  const response = await request.post('/api/login', { data: { email, password: 'wrong-password' } })
  expect(response.status()).toBe(422)
  expect(response.headers()['content-type']).toContain('application/json')
  expect(await response.json()).toMatchObject({ errors: { email: ['These credentials do not match our records.'] } })
})

test('login gives a token', async ({ request }) => {
  const { email } = await register(request)

  const response = await request.post('/api/login', { data: { email, password: 'password' } })
  expect(response.status()).toBe(200)
  const { token } = (await response.json()) as { token: string }
  expect((await request.get('/api/user', { headers: bearer(token) })).status()).toBe(200)
})

test('forgot password, the mail token, then reset gives 200; old tokens get 401 and the new password logs in', async ({ request }) => {
  const { email, token: old } = await register(request)

  const forgot = await request.post('/api/forgot-password', { data: { email } })
  expect(forgot.status()).toBe(200)
  expect(await forgot.json()).toEqual({ status: 'A reset link will be sent if the account exists.' })

  const reset = await request.post('/api/reset-password', {
    data: { token: await resetToken(email), email, password: 'new-password', password_confirmation: 'new-password' },
  })
  expect(reset.status()).toBe(200)
  expect(await reset.json()).toEqual({ status: 'Your password has been reset.' })

  expect((await request.get('/api/user', { headers: bearer(old) })).status()).toBe(401)
  expect((await request.post('/api/login', { data: { email, password: 'password' } })).status()).toBe(422)
  expect((await request.post('/api/login', { data: { email, password: 'new-password' } })).status()).toBe(200)
})

test('/api/user without a token gives 401 JSON with no Accept header', async ({ request }) => {
  const response = await request.get('/api/user')
  expect(response.status()).toBe(401)
  expect(response.headers()['content-type']).toContain('application/json')
  expect(await response.json()).toEqual({ message: 'Unauthenticated.' })
  expect(response.headers()['set-cookie']).toBeUndefined()
})
