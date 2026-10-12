import { Model, RelationNotFoundError } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { useDatabase, type TestDatabase } from './support/models'

class ChaperonePost extends Model {
  protected override table = 'chaperone_posts'
  protected override guarded: string[] = []
  override timestamps = false

  comments() {
    return this.hasMany(ChaperoneComment, 'post_id').chaperone()
  }

  plainComments() {
    return this.hasMany(ChaperoneComment, 'post_id')
  }

  latestComment() {
    return this.hasOne(ChaperoneComment, 'post_id').latest('id').chaperone('post')
  }

  images() {
    return this.morphMany(ChaperoneImage, 'imageable').chaperone()
  }
}

class ChaperoneComment extends Model {
  protected override table = 'chaperone_comments'
  protected override guarded: string[] = []
  override timestamps = false

  post() {
    return this.belongsTo(ChaperonePost, 'post_id')
  }
}

class ChaperoneImage extends Model {
  protected override table = 'chaperone_images'
  protected override guarded: string[] = []
  override timestamps = false

  imageable() {
    return this.morphTo('imageable')
  }
}

let t: TestDatabase
let post: ChaperonePost

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('chaperone_posts', (table) => {
    table.id()
    table.string('title')
  })
  await t.schema.create('chaperone_comments', (table) => {
    table.id()
    table.unsignedBigInteger('post_id')
    table.string('body')
  })
  await t.schema.create('chaperone_images', (table) => {
    table.id()
    table.morphs('imageable')
    table.string('path')
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  for (const table of ['chaperone_posts', 'chaperone_comments', 'chaperone_images']) await t.db.table(table).truncate()
  post = await ChaperonePost.create({ title: 'Hello' })
  for (const body of ['First', 'Second']) await ChaperoneComment.create({ post_id: post.getKey(), body })
  await ChaperoneImage.create({ imageable_type: post.getMorphClass(), imageable_id: post.getKey(), path: 'a.png' })
  t.queries()
})

describe('chaperone() on hasMany', () => {
  test('an eager load sets the parent on each child: reading it needs no query', async () => {
    const [loaded] = (await ChaperonePost.query().with('comments').get()).all()
    expect(t.queries()).toHaveLength(2)
    const comments = loaded!.getRelation('comments').all()
    expect(comments).toHaveLength(2)
    for (const comment of comments) {
      expect(comment.getRelation('post')).toBe(loaded)
      await comment.loadMissing('post')
    }
    expect(t.queries()).toEqual([])
  })

  test('a lazy load (the relation query) sets it too', async () => {
    const comments = await post.comments().get()
    expect(comments.all().map((comment) => comment.getRelation('post'))).toEqual([post, post])
    expect((await post.comments().first())?.getRelation('post')).toBe(post)
    await post.load('comments')
    expect(post.getRelation('comments').first()?.getRelation('post')).toBe(post)
  })

  test('make(), create() and save() through the relation set it', async () => {
    expect(post.comments().make({ body: 'Draft' }).getRelation('post')).toBe(post)
    expect((await post.comments().create({ body: 'Third' })).getRelation('post')).toBe(post)
    const saved = await post.comments().save(new ChaperoneComment().fill({ body: 'Fourth' }))
    expect(saved.getRelation('post')).toBe(post)
  })

  test('without chaperone() the parent is not set', async () => {
    const comments = await post.plainComments().get()
    expect(comments.first()?.relationLoaded('post')).toBe(false)
    expect(post.comments().withoutChaperone().getInverseRelationship()).toBeUndefined()
  })

  test("the inverse is guessed from the foreign key, the parent's class or `owner`, or named", () => {
    expect(post.comments().getInverseRelationship()).toBe('post')
    expect(post.latestComment().getInverseRelationship()).toBe('post')
    expect(post.images().getInverseRelationship()).toBe('imageable')
    expect(post.plainComments().inverse('post').getInverseRelationship()).toBe('post')
  })

  test('naming a relation the child does not have is an error', () => {
    expect(() => post.plainComments().chaperone('author')).toThrow(RelationNotFoundError)
    expect(() => post.plainComments().chaperone('author')).toThrow('Call to undefined relationship [author] on model [ChaperoneComment].')
    expect(() => new ChaperoneImage().hasMany(ChaperoneComment, 'image_id').chaperone()).toThrow(
      'Call to undefined relationship [null] on model [ChaperoneComment].',
    )
  })
})

describe('chaperone() on hasOne and morphMany', () => {
  test('hasOne sets the parent, eagerly and lazily', async () => {
    const [loaded] = (await ChaperonePost.query().with('latestComment').get()).all()
    expect(loaded!.getRelation('latestComment')?.getRelation('post')).toBe(loaded)
    expect((await post.latestComment().getResults())?.getRelation('post')).toBe(post)
  })

  test('morphMany sets the morph parent, eagerly and lazily', async () => {
    const [loaded] = (await ChaperonePost.query().with('images').get()).all()
    t.queries()
    expect(loaded!.getRelation('images').first()?.getRelation('imageable')).toBe(loaded)
    await loaded!.getRelation('images').first()!.loadMissing('imageable')
    expect(t.queries()).toEqual([])
    expect((await post.images().get()).first()?.getRelation('imageable')).toBe(post)
  })
})

describe('serializing a chaperoned tree', () => {
  test("toArray() and JSON.stringify() stop at the cycle: the child's parent has its attributes only", async () => {
    const [loaded] = (await ChaperonePost.query().with('comments').get()).all()
    const array = loaded!.toArray() as { comments: Array<{ post: Record<string, unknown> }> }
    expect(array.comments).toHaveLength(2)
    expect(array.comments[0]!.post).toEqual({ id: loaded!.getKey(), title: 'Hello' })
    expect(JSON.parse(JSON.stringify(loaded))).toEqual(array)
  })
})
