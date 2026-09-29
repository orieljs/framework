import { join } from 'node:path'
import { LogicError, ModelNotFoundError, ModelRegistry, RouteModelResolverImpl } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { Post } from './fixtures/app/app/Models/Post'
import { User } from './fixtures/app/app/Models/User'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class SluggedPost extends Post {
  override getRouteKeyName(): string {
    return 'slug'
  }
}

describeEachDriver('route model binding', (driver, config) => {
  let t: TestDatabase
  let resolver: RouteModelResolverImpl
  let author: User
  let post: Post

  beforeAll(async () => {
    t = useDatabase(driver, config())
    for (const table of ['app_role_user', 'app_posts', 'app_roles', 'app_users']) await t.schema.dropIfExists(table)
    await t.schema.create('app_users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.boolean('is_admin').default(false)
      table.timestamps()
    })
    await t.schema.create('app_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id')
      table.string('title')
      table.string('slug')
      table.timestamps()
      table.softDeletes()
    })
    const registry = new ModelRegistry()
    await registry.discover(join(import.meta.dirname, 'fixtures/app/app/Models'))
    registry.register(SluggedPost)
    resolver = new RouteModelResolverImpl(registry)
  })
  afterAll(async () => {
    for (const table of ['app_posts', 'app_users']) await t.schema.dropIfExists(table)
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('app_posts').truncate()
    await t.db.table('app_users').truncate()
    author = await User.forceCreate({ name: 'Taylor', email: 'taylor@example.com' })
    post = await Post.create({ user_id: author.id, title: 'Hello', slug: 'hello' })
  })

  test('{post} resolves Post by key; {user:email} by column', async () => {
    const bound = await resolver.resolve('post', String(post.id))
    expect(bound).toBeInstanceOf(Post)
    expect((bound as Post).title).toBe('Hello')
    expect(((await resolver.resolve('user', 'taylor@example.com', 'email')) as User).id).toBe(author.id)
  })

  test('parameters that name no model stay strings (undefined)', async () => {
    expect(await resolver.resolve('comment', '1')).toBeUndefined()
  })

  test('a missing row is a ModelNotFound error (404)', async () => {
    const error = await resolver.resolve('post', '999').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ModelNotFoundError)
    expect(error).toMatchObject({ kind: 'ModelNotFound', status: 404, model: 'Post', ids: ['999'] })
  })

  test('a non-numeric value for an integer key is a 404, not a database error', async () => {
    await expect(resolver.resolve('post', 'not-a-number')).rejects.toBeInstanceOf(ModelNotFoundError)
  })

  test('soft-deleted models are not bound (Review Focus #4)', async () => {
    await post.delete()
    await expect(resolver.resolve('post', String(post.id))).rejects.toBeInstanceOf(ModelNotFoundError)
  })

  test('resolveExplicit() (Route.model) and a custom getRouteKeyName()', async () => {
    expect(((await resolver.resolveExplicit(User, 'taylor@example.com', 'email')) as User).name).toBe('Taylor')
    expect(((await resolver.resolve('sluggedPost', 'hello')) as Post).id).toBe(post.id)
    await expect(resolver.resolveExplicit(Date, '1')).rejects.toThrow(LogicError)
  })
})
