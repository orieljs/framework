import { Event, event } from '@orieljs/framework'
import { ConfigRepository, type Application as AppContract } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { describe, expect, test } from 'vitest'
import { Post } from './fixtures/app/app/Models/Post'
import { IntegrationTest } from './support/IntegrationTest'

const configured: unknown[] = []

/** The fixture app with a listener registered through the `events.listen` config pairs. */
class ConfiguredListenerTest extends IntegrationTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    app.make(ConfigRepository).set('events.listen', [['fixture.ping', [(payload: unknown) => void configured.push(payload)]]])
  }
}

describe('model events', () => {
  const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

  test('a model event reaches a string listener with the model as its argument', async () => {
    const seen: unknown[] = []
    Event.listen('eloquent.created: Post', (post: unknown) => void seen.push(post))
    const post = await Post.create({ title: 'x', body: 'y', user_id: (await t.user()).getKey() })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBe(post)
  })

  test('the listener of a previous test is gone', async () => {
    const seen: unknown[] = []
    Event.listen('eloquent.updated: Post', (post: unknown) => void seen.push(post))
    const post = await Post.create({ title: 'x', body: 'y', user_id: (await t.user()).getKey() })
    expect(seen).toHaveLength(0)
    await post.update({ title: 'z' })
    expect(seen).toEqual([post])
  })

  test('until() returns the first non-undefined result, false included, and a false from creating cancels the save', async () => {
    const order: string[] = []
    Event.listen('eloquent.creating: Post', () => void order.push('first'))
    Event.listen('eloquent.creating: Post', () => false)
    Event.listen('eloquent.creating: Post', () => void order.push('never'))
    expect(await Event.until('eloquent.creating: Post', [new Post()])).toBe(false)
    order.length = 0

    const post = new Post().fill({ title: 'x', body: 'y', user_id: 1 })
    expect(await post.save()).toBe(false)
    expect(post.exists).toBe(false)
    expect(order).toEqual(['first'])
    await t.assertDatabaseCount('posts', 0)
  })

  test('a saving listener returning false cancels an update too', async () => {
    const post = await Post.create({ title: 'x', body: 'y', user_id: (await t.user()).getKey() })
    Event.listen('eloquent.saving: Post', () => false)
    post.setAttribute('title', 'changed')
    expect(await post.save()).toBe(false)
    await t.assertDatabaseHas('posts', { id: post.getKey(), title: 'x' })
  })

  test('saveQuietly() fires no events', async () => {
    const seen: unknown[] = []
    Event.listen('eloquent.creating: Post', () => void seen.push(1))
    const post = new Post().fill({ title: 'x', body: 'y', user_id: (await t.user()).getKey() })
    expect(await post.saveQuietly()).toBe(true)
    expect(seen).toHaveLength(0)
    await t.assertDatabaseCount('posts', 1)
  })
})

describe('listeners from config', () => {
  ConfiguredListenerTest.boot()

  test('an event listener registered in config runs before event() resolves', async () => {
    configured.length = 0
    await event('fixture.ping', ['payload'])
    expect(configured).toEqual(['payload'])
  })
})
