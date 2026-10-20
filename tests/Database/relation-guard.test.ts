import { join } from 'node:path'
import { ConfigRepository, DatabaseManager } from '@orieljs/contracts'
import { Application } from '@orieljs/foundation'
import { DatabaseServiceProvider, Model, type DatabaseManagerImpl } from '@orieljs/database'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest'
import { useDatabase, type TestDatabase } from './support/models'

class GuardUser extends Model {
  declare id: number
  declare name: string
  protected override table = 'guard_users'
  protected override fillable = ['name']
  override timestamps = false
}

class GuardPost extends Model {
  declare id: number
  declare title: string
  protected override table = 'guard_posts'
  protected override fillable = ['title', 'user_id']
  override timestamps = false

  author() {
    return this.belongsTo(GuardUser, 'user_id')
  }

  comments() {
    return this.hasMany(GuardComment, 'post_id')
  }

  headline(): string {
    return this.title.toUpperCase()
  }
}

class GuardComment extends Model {
  protected override table = 'guard_comments'
  protected override fillable = ['body', 'post_id']
  override timestamps = false
}

let t: TestDatabase
let post: GuardPost
let warn: MockInstance<typeof console.warn>

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('guard_users', (table) => {
    table.id()
    table.string('name')
  })
  await t.schema.create('guard_posts', (table) => {
    table.id()
    table.string('title')
    table.unsignedBigInteger('user_id')
  })
  await t.schema.create('guard_comments', (table) => {
    table.id()
    table.string('body')
    table.unsignedBigInteger('post_id')
  })
  const user = await GuardUser.create({ name: 'Ann' })
  post = await GuardPost.create({ title: 'Hello', user_id: user.id })
  await GuardComment.create({ body: 'First', post_id: post.id })
})
afterAll(() => t.close())
beforeEach(() => {
  Model.warnOnRelationPropertyAccess(true)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  warn.mockRestore()
  Model.warnOnRelationPropertyAccess(true)
})

describe('reading a relation method as if it were the related model', () => {
  test("post.author.name is still the method's name, and a warning says how to read the relation", () => {
    expect(post.author.name).toBe('author')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toBe(
      "[GuardPost] author is a method, so author.name reads the function, not an attribute of a related model. " +
        "Read a loaded relation with getRelation('author') (after with('author') or load('author')), or query it with " +
        'await author().first().',
    )
  })

  test('each class, method and property warns once', () => {
    void post.author.name
    void post.author.name
    void GuardPost.prototypeInstance().author.name
    expect(warn).toHaveBeenCalledTimes(1)
    void (post.author as unknown as { email?: unknown }).email
    void post.comments.length
    void (post.comments as unknown as { count?: unknown }).count
    expect(warn.mock.calls.map(([message]) => String(message).split(',')[0])).toEqual([
      '[GuardPost] author is a method',
      '[GuardPost] author is a method',
      '[GuardPost] comments is a method',
      '[GuardPost] comments is a method',
    ])
    expect(String(warn.mock.calls[2]![0])).toContain('comments.length reads the function')
  })

  test('awaiting the method instead of calling it warns too', async () => {
    const value: unknown = await (post as unknown as { headline: unknown }).headline
    expect(typeof value).toBe('function')
    expect(String(warn.mock.calls[0]![0])).toContain('[GuardPost] headline is a method, so headline.then reads the function')
  })

  test('calling, binding and comparing the methods warns about nothing', async () => {
    expect((await post.author().first())?.name).toBe('Ann')
    expect((await post.comments().get()).count()).toBe(1)
    expect(post.headline()).toBe('HELLO')
    expect(typeof post.author).toBe('function')
    expect(post.author).toBe(post.author)
    expect(post.headline.call(post)).toBe('HELLO')
    expect(post.headline.bind(post)()).toBe('HELLO')
    expect(post.headline.apply(post, [])).toBe('HELLO')
    expect(String(post.headline.toString())).toContain('toUpperCase')
    await post.load('author')
    expect(post.getRelation('author')?.name).toBe('Ann')
    expect(warn).not.toHaveBeenCalled()
  })

  test("Model's own methods and attributes are never guarded", () => {
    expect(post.save.name).toBe('save')
    expect(post.getRelation.length).toBe(1)
    expect(post.title).toBe('Hello')
    expect(warn).not.toHaveBeenCalled()
  })

  test('warnOnRelationPropertyAccess(false) turns the guard off', () => {
    Model.warnOnRelationPropertyAccess(false)
    expect(Model.warnsOnRelationPropertyAccess()).toBe(false)
    expect(post.comments.name).toBe('comments')
    expect(post.comments).toBe(GuardPost.prototype.comments)
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('DatabaseServiceProvider', () => {
  let app: Application | undefined
  afterEach(async () => {
    await (app?.make(DatabaseManager) as DatabaseManagerImpl | undefined)?.disconnectAll()
    app = undefined
    Model.warnOnRelationPropertyAccess(true)
  })

  const boot = async (environment: string): Promise<Application> => {
    const created = await Application.configure({ basePath: join(import.meta.dirname, 'fixtures/app') }).withProviders([DatabaseServiceProvider]).create()
    created.make(ConfigRepository).set('app.env', environment)
    await created.boot()
    return (app = created)
  }

  test('turns the guard on outside production and off in production', async () => {
    await boot('production')
    expect(Model.warnsOnRelationPropertyAccess()).toBe(false)
    await boot('local')
    expect(Model.warnsOnRelationPropertyAccess()).toBe(true)
  })
})
