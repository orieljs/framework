import { ConfigRepository } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { Post, postCreatedCount } from './fixtures/app/app/Models/Post'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

async function createPost(): Promise<void> {
  await Post.create({ title: 'x', body: 'y', user_id: (await t.user()).getKey() })
}

// These tests run in this order: each relies on the previous one having run in a different app.
test('booted listener fires (first test)', async () => {
  await createPost()
  expect(postCreatedCount()).toBe(1)
})

test('booted listener fires again in a fresh app (second test)', async () => {
  await createPost()
  expect(postCreatedCount()).toBe(2)
})

test('artisan inspire works (first)', async () => {
  await t.artisan('inspire').assertExitCode(0)
})

test('artisan inspire works (second)', async () => {
  await t.artisan('inspire').assertExitCode(0)
})

test('config.set in one test…', () => {
  t.app.make(ConfigRepository).set('app.name', 'Changed')
  expect(t.app.make(ConfigRepository).get('app.name')).toBe('Changed')
})

test('…does not leak into the next', () => {
  expect(t.app.make(ConfigRepository).get('app.name')).toBe('Oriel')
})
