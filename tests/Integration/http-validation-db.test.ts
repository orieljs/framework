import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

test('invalid input redirects back with errors and old input, and writes nothing', async () => {
  const user = await t.user()
  ;(await t.actingAs(user).from('/posts/create').post('/posts', { title: '' }))
    .assertRedirect('/posts/create')
    .assertSessionHasErrors(['title'])
    .assertSessionHasInput('title', null)
  await t.assertDatabaseCount('posts', 0)
})

test('valid input is stored and the bound model is shown', async () => {
  const user = await t.user()
  const response = await t.actingAs(user).post('/posts', { title: 'Hello', body: 'World' })
  response.assertRedirect()
  await t.assertDatabaseHas('posts', { title: 'Hello', user_id: user.getKey() })
  ;(await t.actingAs(user).get(response.headers.get('location')!)).assertOk().assertJson({ title: 'Hello' })
})

test('JSON requests get 422 with the error bag', async () => {
  ;(await t.actingAs(await t.user()).postJson('/posts', {})).assertUnprocessable().assertJsonValidationErrors(['title'])
})

test('a missing bound model is 404', async () => {
  ;(await t.actingAs(await t.user()).get('/posts/999')).assertNotFound()
})
