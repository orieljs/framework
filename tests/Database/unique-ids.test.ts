import { HasUlids, HasUuids, Model } from '@orieljs/database'
import { Str } from '@orieljs/support'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class UniqueIdPost extends HasUuids(Model) {
  protected override table = 'unique_id_posts'
  protected override guarded: string[] = []
}

class UniqueIdTag extends HasUlids(Model) {
  protected override table = 'unique_id_tags'
  protected override guarded: string[] = []
}

/** uniqueIds() may name another column: the key stays an incrementing integer, `public_id` gets the UUID. */
class UniqueIdComment extends HasUuids(Model) {
  protected override table = 'unique_id_comments'
  protected override guarded: string[] = []

  override uniqueIds(): string[] {
    return ['public_id']
  }
}

test('HasUuids and HasUlids make the key a non-incrementing string', () => {
  expect(new UniqueIdPost().getKeyType()).toBe('string')
  expect(new UniqueIdPost().getIncrementing()).toBe(false)
  expect(new UniqueIdPost().usesUniqueIds()).toBe(true)
  expect(new UniqueIdPost().uniqueIds()).toEqual(['id'])
  expect(new UniqueIdTag().getKeyType()).toBe('string')
  expect(new UniqueIdTag().getIncrementing()).toBe(false)
  expect(new UniqueIdComment().getKeyType()).toBe('int')
  expect(new UniqueIdComment().getIncrementing()).toBe(true)
})

test('a plain model has no unique ids, and accepts any value as one', () => {
  class PlainUniqueIdModel extends Model {}
  const plain = new PlainUniqueIdModel()
  expect(plain.usesUniqueIds()).toBe(false)
  expect(plain.uniqueIds()).toEqual([])
  expect(plain.newUniqueId()).toBeUndefined()
  expect(plain.isValidUniqueId('anything')).toBe(true)
})

test('newUniqueId() is an ordered UUID (v7) or a lower-case ULID; isValidUniqueId() checks the shape', () => {
  const uuid = new UniqueIdPost().newUniqueId()
  expect(uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  const ulid = new UniqueIdTag().newUniqueId()
  expect(ulid).toMatch(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/)
  expect(new UniqueIdPost().isValidUniqueId(uuid)).toBe(true)
  expect(new UniqueIdPost().isValidUniqueId('not-a-uuid')).toBe(false)
  expect(new UniqueIdTag().isValidUniqueId(ulid)).toBe(true)
  expect(new UniqueIdTag().isValidUniqueId(uuid)).toBe(false)
})

describeEachDriver('unique string ids', (driver, config) => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase(driver, config())
    for (const table of ['unique_id_posts', 'unique_id_tags', 'unique_id_comments']) await t.schema.dropIfExists(table)
    await t.schema.create('unique_id_posts', (table) => {
      table.uuid('id').primary()
      table.string('title')
      table.timestamps()
    })
    await t.schema.create('unique_id_tags', (table) => {
      table.ulid('id').primary()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('unique_id_comments', (table) => {
      table.id()
      table.uuid('public_id')
      table.string('body')
      table.timestamps()
    })
  })
  afterAll(async () => {
    for (const table of ['unique_id_posts', 'unique_id_tags', 'unique_id_comments']) await t.schema.dropIfExists(table)
    await t.close()
  })
  beforeEach(async () => {
    for (const table of ['unique_id_posts', 'unique_id_tags', 'unique_id_comments']) await t.db.table(table).truncate()
  })

  test('create() fills the key with a new UUID, and the row is found by it', async () => {
    const post = await UniqueIdPost.create({ title: 'Hello' })
    expect(Str.isUuid(post.getKey())).toBe(true)
    expect((await UniqueIdPost.query().find(post.getKey()))?.getAttribute('title')).toBe('Hello')
  })

  test('find() with an array looks the ids up, skipping malformed ones', async () => {
    const first = await UniqueIdPost.create({ title: 'One' })
    const second = await UniqueIdPost.create({ title: 'Two' })
    const found = await UniqueIdPost.find([first.getKey(), second.getKey(), 'not-a-uuid'])
    expect(found.all().map((post) => post.getAttribute('title')).sort()).toEqual(['One', 'Two'])
  })

  test('a key given on create() is kept', async () => {
    const id = '0199d0a8-6f6b-7c4e-9a52-3e1f7d9c2b10'
    const post = await UniqueIdPost.create({ id, title: 'Given' })
    expect(post.getKey()).toBe(id)
    expect(await t.db.table('unique_id_posts').value('title')).toBe('Given')
  })

  test('HasUlids fills a lower-case ULID', async () => {
    const tag = await UniqueIdTag.create({ name: 'Routing' })
    expect(tag.getKey()).toMatch(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/)
    expect((await UniqueIdTag.query().find(tag.getKey()))?.getAttribute('name')).toBe('Routing')
  })

  test('another column named by uniqueIds() gets the UUID; the integer key still increments', async () => {
    const comment = await UniqueIdComment.create({ body: 'First' })
    expect(typeof comment.getKey()).toBe('number')
    expect(Str.isUuid(comment.getAttribute('public_id'))).toBe(true)
  })
})
