import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { DatabaseManagerImpl, Model, type ModelKey } from '@orieljs/database'
import { createPayload, decodePayload, encodePayload, restoreJob } from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

class QueuedUser extends Model {
  protected override table = 'queued_users'
  protected override guarded: string[] = []
}

class QueuedComment extends Model {
  protected override table = 'queued_comments'
  protected override guarded: string[] = []

  user() {
    return this.belongsTo(QueuedUser, 'user_id')
  }

  post() {
    return this.belongsTo(QueuedPost, 'post_id')
  }
}

class QueuedPost extends Model {
  protected override table = 'queued_posts'
  protected override guarded: string[] = []

  comments() {
    return this.hasMany(QueuedComment, 'post_id')
  }

  author() {
    return this.belongsTo(QueuedUser, 'user_id')
  }
}

/** What a queued job carries: a model, or an object holding one (a notification's field). */
class AnnouncePost {
  constructor(readonly post: QueuedPost) {}
  handle() {}
}

class Envelope {
  constructor(readonly comment: QueuedComment) {}
}

class NotifyCommenter {
  constructor(readonly envelope: Envelope) {}
  handle() {}
}

let db: DatabaseManagerImpl
let registry: ClassRegistry
let postId: ModelKey | null | undefined

/** The job as the worker gets it: encoded, decoded, then restored. */
async function roundTrip<J extends object>(job: J): Promise<J> {
  return restoreJob(decodePayload(encodePayload(createPayload(job as never, registry))), registry) as Promise<J>
}

beforeAll(async () => {
  db = new DatabaseManagerImpl({
    default: 'sqlite',
    connections: { sqlite: { driver: 'sqlite', database: ':memory:' }, archive: { driver: 'sqlite', database: ':memory:' } },
  })
  const app = new Container()
  app.instance(DatabaseManager, db)
  Container.setInstance(app)
  for (const name of ['sqlite', 'archive']) {
    const schema = db.connection(name).getSchemaBuilder()
    await schema.create('queued_users', (t) => {
      t.id()
      t.string('name')
      t.timestamps()
    })
    await schema.create('queued_posts', (t) => {
      t.id()
      t.string('title')
      t.integer('user_id')
      t.timestamps()
    })
    await schema.create('queued_comments', (t) => {
      t.id()
      t.integer('post_id')
      t.integer('user_id')
      t.string('body')
      t.timestamps()
    })
  }
  const ann = await QueuedUser.create({ name: 'Ann' })
  const bo = await QueuedUser.create({ name: 'Bo' })
  const post = await QueuedPost.create({ title: 'Hello', user_id: ann.getKey() })
  postId = post.getKey()
  await QueuedComment.create({ post_id: postId, user_id: ann.getKey(), body: 'First' })
  await QueuedComment.create({ post_id: postId, user_id: bo.getKey(), body: 'Second' })
  await db.connection('archive').table('queued_posts').insert({ id: postId, title: 'Archived', user_id: 0 })
})

afterAll(async () => {
  Model.clearBootedModels()
  Container.setInstance(undefined)
  await db.disconnectAll()
})

beforeEach(() => {
  registry = new ClassRegistry()
})

const loadedPost = (...relations: string[]) => QueuedPost.query().with(...relations).findOrFail(postId)

describe('a queued model keeps its loaded relations (SerializesModels)', () => {
  test('stores the names of the loaded relations, nested ones as dotted paths', async () => {
    const payload = createPayload(new AnnouncePost(await loadedPost('comments.user', 'author')), registry)
    expect(payload.data.post).toEqual({ __oriel: 'model', class: 'QueuedPost', key: postId, relations: ['comments', 'comments.user', 'author'] })
  })

  test("on the worker the model is fetched again with comments.user loaded", async () => {
    const restored = await roundTrip(new AnnouncePost(await loadedPost('comments.user')))
    expect(restored.post).toBeInstanceOf(QueuedPost)
    expect(restored.post.relationLoaded('comments')).toBe(true)
    const comments = restored.post.getRelation('comments').all()
    expect(comments.map((comment) => comment.getAttribute('body'))).toEqual(['First', 'Second'])
    expect(comments.every((comment) => comment.relationLoaded('user'))).toBe(true)
    expect(comments.map((comment) => comment.getRelation('user')?.getAttribute('name'))).toEqual(['Ann', 'Bo'])
  })

  test('a model inside another object (a notification field) keeps its relations too', async () => {
    const comment = await QueuedComment.query().with('post.author').firstOrFail()
    const restored = await roundTrip(new NotifyCommenter(new Envelope(comment)))
    expect(restored.envelope.comment.relationLoaded('post')).toBe(true)
    expect(restored.envelope.comment.getRelation('post')?.getRelation('author')?.getAttribute('name')).toBe('Ann')
  })

  test('a model with nothing loaded stores no relations, as before', async () => {
    const payload = createPayload(new AnnouncePost(await QueuedPost.findOrFail(postId)), registry)
    expect(payload.data.post).toEqual({ __oriel: 'model', class: 'QueuedPost', key: postId })
  })

  test('a relation set by hand under a name with no relation method is not stored', async () => {
    const post = await QueuedPost.findOrFail(postId)
    post.setRelation('highlight', await QueuedComment.query().firstOrFail())
    const payload = createPayload(new AnnouncePost(post), registry)
    expect(payload.data.post).toEqual({ __oriel: 'model', class: 'QueuedPost', key: postId })
  })

  test('a loaded collection contributes only the nested relations every member has', async () => {
    const post = await loadedPost('comments')
    const [first] = post.getRelation('comments').all()
    await first!.load('user')
    const payload = createPayload(new AnnouncePost(post), registry)
    expect((payload.data.post as { relations: string[] }).relations).toEqual(['comments'])
  })

  test('a child pointing back at its parent (chaperone) is not followed forever', async () => {
    const post = await loadedPost('comments')
    for (const comment of post.getRelation('comments').all()) comment.setRelation('post', post)
    const payload = createPayload(new AnnouncePost(post), registry)
    expect((payload.data.post as { relations: string[] }).relations).toEqual(['comments', 'comments.post'])
  })

  test('the model comes back from the connection it was read from', async () => {
    const archived = (await new QueuedPost().setConnection('archive').newQuery().find(postId))!
    const payload = createPayload(new AnnouncePost(archived), registry)
    expect(payload.data.post).toEqual({ __oriel: 'model', class: 'QueuedPost', key: postId, connection: 'archive' })
    const restored = await roundTrip(new AnnouncePost(archived))
    expect(restored.post.getConnectionName()).toBe('archive')
    expect(restored.post.getAttribute('title')).toBe('Archived')
  })

  test('a payload written before relations were stored still restores', async () => {
    registry.register(AnnouncePost)
    registry.register(QueuedPost)
    const restored = await restoreJob<AnnouncePost & { handle(): void }>(
      { uuid: 'u', job: 'AnnouncePost', displayName: 'AnnouncePost', attempts: 0, pushedAt: 0, data: { post: { __oriel: 'model', class: 'QueuedPost', key: postId as number } } },
      registry,
    )
    expect(restored.post.getAttribute('title')).toBe('Hello')
    expect(restored.post.relationLoaded('comments')).toBe(false)
  })
})
