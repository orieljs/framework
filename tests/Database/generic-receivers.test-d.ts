import type {} from './fixtures/types-app/types/models'
import { EloquentCollection, Model, type Builder, type HasMany } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'

// Inside a model's own methods `this` is a type parameter, and so is a generic helper's model: their writes and loads
// take any attributes and relations, as before typed writes, unless the model's generated types say otherwise.

class Note extends Model {}

class Untyped extends Model {
  notes(): HasMany<Note> {
    return this.hasMany(Note)
  }

  async publish() {
    return this.update({ published_at: new Date() })
  }

  bump() {
    return this.fill({ title: 'x' }).forceFill({ votes: 1 })
  }

  async loads() {
    await this.loadMissing('notes')
    await this.loadCount('notes')
    await this.loadSum('notes', 'id')
    return this.load('notes')
  }
}

test("an untyped model's own methods write and load as before", async () => {
  const model = new Untyped()
  expectTypeOf(await model.publish()).toEqualTypeOf<boolean>()
  expectTypeOf(model.bump()).toEqualTypeOf<Untyped>()
  expectTypeOf(await model.loads()).toMatchTypeOf<Untyped>()
})

test('generic helpers over a model, a builder or a collection take any attributes and relations', () => {
  function touch<M extends Model>(model: M) {
    return model.fill({ touched: 1 }).forceFill({ seen: true })
  }
  async function refresh<M extends Model>(model: M) {
    await model.update({ touched: 2 })
    return model.load('comments')
  }
  function popular<M extends Model>(query: Builder<M>) {
    return query.has('comments').whereHas('comments').doesntHave('likes').with('comments').withCount('comments').withSum('comments', 'votes')
  }
  function write<M extends Model>(query: Builder<M>) {
    return [query.create({ title: 'x' }), query.firstOrCreate({ title: 'x' }, { body: 'y' }), query.update({ title: 'y' })]
  }
  function loadAll<M extends Model>(list: EloquentCollection<M>) {
    return [list.load('comments'), list.loadMissing('comments'), list.loadCount('comments')]
  }
  expectTypeOf(touch<Untyped>).returns.toEqualTypeOf<Untyped>()
  void [refresh, popular, write, loadAll]
})

test("a typed model's own methods are checked as its callers are", async () => {
  // Article's publish(), bump() and withComments() write and load through `this` (see the fixture), and its
  // checksItsOwnWrites() expects a misspelt column and relation to fail.
  const article = new Article()
  expectTypeOf(await article.publish()).toEqualTypeOf<boolean>()
  expectTypeOf(article.bump()).toEqualTypeOf<Article>()
  // @ts-expect-error not a column, from outside as before
  article.fill({ titel: 'x' })
})
