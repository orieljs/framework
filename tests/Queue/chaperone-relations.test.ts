import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { DatabaseManagerImpl, Model, type ModelKey } from '@orieljs/database'
import { createPayload, decodePayload, encodePayload, restoreJob } from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { afterAll, beforeAll, expect, test } from 'vitest'

class ChaperoneQueuePost extends Model {
  protected override table = 'chaperone_queue_posts'
  protected override guarded: string[] = []
  override timestamps = false

  comments() {
    return this.hasMany(ChaperoneQueueComment, 'post_id').chaperone('post')
  }
}

class ChaperoneQueueComment extends Model {
  protected override table = 'chaperone_queue_comments'
  protected override guarded: string[] = []
  override timestamps = false

  post() {
    return this.belongsTo(ChaperoneQueuePost, 'post_id')
  }
}

class AnnounceChaperonedPost {
  constructor(readonly post: ChaperoneQueuePost) {}
  handle() {}
}

let db: DatabaseManagerImpl
let postId: ModelKey | null | undefined

beforeAll(async () => {
  db = new DatabaseManagerImpl({ default: 'sqlite', connections: { sqlite: { driver: 'sqlite', database: ':memory:' } } })
  const app = new Container()
  app.instance(DatabaseManager, db)
  Container.setInstance(app)
  const schema = db.connection().getSchemaBuilder()
  await schema.create('chaperone_queue_posts', (t) => {
    t.id()
    t.string('title')
  })
  await schema.create('chaperone_queue_comments', (t) => {
    t.id()
    t.integer('post_id')
    t.string('body')
  })
  const post = await ChaperoneQueuePost.create({ title: 'Hello' })
  postId = post.getKey()
  for (const body of ['First', 'Second']) await ChaperoneQueueComment.create({ post_id: postId, body })
})

afterAll(async () => {
  Model.clearBootedModels()
  Container.setInstance(undefined)
  await db.disconnectAll()
})

test('a queued model with a chaperoned relation round-trips without following the cycle', async () => {
  const registry = new ClassRegistry()
  const post = await ChaperoneQueuePost.query().with('comments').findOrFail(postId)
  const payload = createPayload(new AnnounceChaperonedPost(post), registry)
  expect((payload.data.post as { relations: string[] }).relations).toEqual(['comments', 'comments.post'])

  const restored = (await restoreJob(decodePayload(encodePayload(payload)), registry)) as AnnounceChaperonedPost
  const comments = restored.post.getRelation('comments').all()
  expect(comments.map((comment) => comment.getAttribute('body'))).toEqual(['First', 'Second'])
  for (const comment of comments) expect(comment.getRelation('post')).toBe(restored.post)

  const json = JSON.parse(JSON.stringify(restored.post)) as { title: string; comments: { body: string }[] }
  expect(json.title).toBe('Hello')
  expect(json.comments.map((comment) => comment.body)).toEqual(['First', 'Second'])
})
