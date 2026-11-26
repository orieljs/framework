import { JsonResource } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { afterEach, describe, expect, test } from 'vitest'
import { Post } from './fixtures/app/app/Models/Post'
import { User } from './fixtures/app/app/Models/User'
import { IntegrationTest } from './support/IntegrationTest'

afterEach(() => void (JsonResource.wrapper = 'data'))

describe('API resources in the fixture app', () => {
  const t = IntegrationTest.boot({ uses: [RefreshDatabase] })
  const seed = async () => {
    const user = await User.create({ name: 'Ann', email: 'ann@example.com', password: 'x' })
    const post = await Post.create({ title: 'Hello', body: 'World', user_id: user.getKey() })
    await Post.create({ title: 'Second', body: 'Post', user_id: user.getKey() })
    return { user, post }
  }

  test('a route returning a resource answers {data: …} as JSON', async () => {
    const { post } = await seed()
    const response = await t.getJson(`/api/resources/posts/${String(post.getKey())}`)
    response.assertOk().assertHeader('content-type', 'application/json')
    expect(Object.keys(response.json() as object)).toEqual(['data'])
  })

  test("whenLoaded gives a loaded relation and drops one that isn't", async () => {
    const { user, post } = await seed()
    const loaded = (await t.getJson(`/api/resources/posts/${String(post.getKey())}`)).json() as { data: Record<string, unknown> }
    expect(loaded.data).toEqual({ id: post.getKey(), title: 'Hello', user: { id: user.getKey(), name: 'Ann' }, author_name: 'Ann' })
    const bare = (await t.getJson(`/api/resources/posts/${String(post.getKey())}/bare`)).json() as { data: Record<string, unknown> }
    expect(bare.data).toEqual({ id: post.getKey(), title: 'Hello' })
  })

  test("whenLoaded's callback gets the related model, and a loaded null is null", async () => {
    const orphan = await Post.create({ title: 'Orphan', body: 'x', user_id: 999 })
    const loaded = (await t.getJson(`/api/resources/posts/${String(orphan.getKey())}`)).json() as { data: Record<string, unknown> }
    expect(loaded.data).toEqual({ id: orphan.getKey(), title: 'Orphan', user: null, author_name: null })
  })

  test('whenCounted reads <relation>_count from withCount() and drops it otherwise', async () => {
    const { user } = await seed()
    expect(((await t.getJson(`/api/resources/users/${String(user.getKey())}`)).json() as { data: unknown }).data).toEqual({ id: user.getKey(), name: 'Ann', posts_count: 2 })
    expect(((await t.getJson(`/api/resources/users/${String(user.getKey())}/bare`)).json() as { data: unknown }).data).toEqual({ id: user.getKey(), name: 'Ann' })
  })

  test('a model created in the request answers 201, and a fetched model answers 200 after save()', async () => {
    const { post } = await seed()
    ;(await t.postJson('/api/resources/posts')).assertStatus(201)
    const updated = await t.putJson(`/api/resources/posts/${String(post.getKey())}`)
    updated.assertOk()
    expect((updated.json() as { data: { title: string } }).data.title).toBe('Changed')
  })

  test("collection(this.whenLoaded('posts')) drops its key when not loaded", async () => {
    const { user } = await seed()
    const loaded = ((await t.getJson(`/api/resources/users/${String(user.getKey())}/posts`)).json() as { data: { posts: Array<{ title: string }> } }).data
    expect(loaded.posts.map((post) => post.title)).toEqual(['Hello', 'Second'])
    const bare = ((await t.getJson(`/api/resources/users/${String(user.getKey())}/bare`)).json() as { data: object }).data
    expect('posts' in bare).toBe(false)
  })

  test('a collection class pages its models', async () => {
    await seed()
    const json = (await t.getJson('/api/resources/posts')).json() as { data: Array<{ title: string }>; links: object; meta: { total: number } }
    expect([json.data.map((post) => post.title), json.meta.total, Object.keys(json.links)]).toEqual([['Hello'], 2, ['first', 'last', 'prev', 'next']])
  })
})
