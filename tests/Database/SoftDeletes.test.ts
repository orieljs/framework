import { LogicError, Model } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class Article extends Model {
  declare id: number
  declare title: string
  declare votes: number
  declare deleted_at: Date | null
  declare updated_at: Date | null
  protected override table = 'sd_articles'
  protected override fillable = ['title', 'votes']
  protected override softDeletes = true
}

class HardArticle extends Model {
  protected override table = 'sd_articles'
  protected override fillable = ['title']
}

describeEachDriver('soft deletes', (driver, config) => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('sd_articles')
    await t.schema.create('sd_articles', (table) => {
      table.id()
      table.string('title')
      table.integer('votes').default(0)
      table.timestamps()
      table.softDeletes()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('sd_articles')
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('sd_articles').truncate()
  })

  const seed = async () => {
    const kept = await Article.create({ title: 'Kept', votes: 1 })
    const trashed = await Article.create({ title: 'Trashed', votes: 2 })
    await trashed.delete()
    return { kept, trashed }
  }

  test('delete() sets deleted_at and updated_at, keeps the row, and the model stays "existing"', async () => {
    const { trashed } = await seed()
    expect(trashed.trashed()).toBe(true)
    expect(trashed.exists).toBe(true)
    expect(trashed.deleted_at).toBeInstanceOf(Date)
    expect(trashed.updated_at?.getTime()).toBe(trashed.deleted_at?.getTime())
    expect(await t.db.table('sd_articles').count()).toBe(2)
  })

  test('trashed rows are invisible to every read by default (Review Focus #4)', async () => {
    const { trashed } = await seed()
    expect(await Article.find(trashed.id)).toBeUndefined()
    await expect(Article.findOrFail(trashed.id)).rejects.toThrow('No query results for model [Article]')
    expect(await Article.count()).toBe(1)
    expect(await Article.where('title', 'Trashed').exists()).toBe(false)
    expect((await Article.orderBy('id').pluck('title')).all()).toEqual(['Kept'])
    expect((await Article.orderBy('id').paginate(10)).total()).toBe(1)
    // An orWhere can't escape the scope: it is grouped before "deleted_at is null" is added.
    expect(await Article.where('title', 'Kept').orWhere('title', 'Trashed').count()).toBe(1)
    expect((await Article.where('votes', '>', 0).get()).all().map((a) => a.title)).toEqual(['Kept'])
  })

  test('increment() and decrement() on an unsaved model leave trashed rows alone', async () => {
    await seed()
    expect(await new Article().increment('votes', 10)).toBe(1)
    expect(await new Article().decrement('votes', 3)).toBe(1)
    const votes = await t.db.table('sd_articles').orderBy('id').pluck('votes')
    expect(votes.all().map(Number)).toEqual([8, 2])
  })

  test('withTrashed(), onlyTrashed() and withoutTrashed()', async () => {
    await seed()
    expect(await Article.withTrashed().count()).toBe(2)
    expect((await Article.onlyTrashed().pluck('title')).all()).toEqual(['Trashed'])
    expect(await Article.withoutTrashed().count()).toBe(1)
    expect(await Article.query().withTrashed(false).count()).toBe(1)
  })

  test('restore() brings a model back; the builder can restore many', async () => {
    const { trashed } = await seed()
    expect(await trashed.restore()).toBe(true)
    expect(trashed.trashed()).toBe(false)
    expect(await Article.count()).toBe(2)
    await Article.query().delete()
    expect(await Article.count()).toBe(0)
    expect(await Article.onlyTrashed().restore()).toBe(2)
    expect(await Article.count()).toBe(2)
  })

  test('forceDelete() removes the row, on a model or a query', async () => {
    const { kept, trashed } = await seed()
    expect(await trashed.forceDelete()).toBe(true)
    expect(trashed.exists).toBe(false)
    expect(await Article.withTrashed().count()).toBe(1)
    await Article.whereKey(kept.id).forceDelete()
    expect(await t.db.table('sd_articles').count()).toBe(0)
  })

  test('refresh() still finds a trashed model', async () => {
    const { trashed } = await seed()
    await t.db.table('sd_articles').where('id', trashed.id).update({ title: 'Renamed' })
    expect((await trashed.refresh()).title).toBe('Renamed')
  })

  test('models without soft deletes delete for real and refuse trashed()/restore()', async () => {
    const article = await HardArticle.create({ title: 'Hard' })
    expect(() => article.trashed()).toThrow(LogicError)
    await expect(article.restore()).rejects.toThrow('restore() needs soft deletes: set `protected softDeletes = true` on [HardArticle].')
    expect(await article.forceDelete()).toBe(true)
    expect(await t.db.table('sd_articles').count()).toBe(0)
  })
})
