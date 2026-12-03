import type {} from './fixtures/types-app/types/models'
import type { Row } from '@orieljs/contracts'
import { Model, raw } from '@orieljs/database'
import { test } from 'vitest'
import { Article, ArticleStatus } from './fixtures/types-app/app/Models/Article'

// Article and Comment declare no attributes: their types come from the generated fixtures/types-app/types/models.d.ts.

declare const article: Article
declare const validated: { title: unknown; body?: unknown }
declare const row: Row

test('a misspelt key fails', () => {
  // @ts-expect-error not a column
  void Article.create({ titel: 'x' })
  // @ts-expect-error not a column
  void Article.make({ titel: 'x' })
  // @ts-expect-error not a column
  void Article.forceCreate({ titel: 'x' })
  // @ts-expect-error not a column
  void Article.firstOrCreate({ titel: 'x' })
  // @ts-expect-error not a column
  void Article.firstOrCreate({ title: 'x' }, { bdy: 'y' })
  // @ts-expect-error not a column
  void Article.updateOrCreate({ title: 'x' }, { titel: 'y' })
  // @ts-expect-error not a column
  void Article.firstOrNew({ titel: 'x' })
  // @ts-expect-error not a column
  article.fill({ titel: 'x' })
  // @ts-expect-error not a column
  article.forceFill({ titel: 'x' })
  // @ts-expect-error not a column
  void article.update({ titel: 'x' })
  // @ts-expect-error not a column
  void Article.query().where('id', 1).update({ titel: 'x' })
  // @ts-expect-error not a column of Comment
  void article.comments().create({ bdy: 'x' })
})

test('a wrong type fails', () => {
  // @ts-expect-error a list isn't a string
  void Article.create({ title: ['x'] })
  // @ts-expect-error title isn't nullable
  void Article.create({ title: null })
  // @ts-expect-error not one of the statuses
  void Article.create({ status: 'archived' })
  // @ts-expect-error not a boolean
  void Article.create({ is_featured: 'yes' })
  // @ts-expect-error not a date
  void Article.create({ published_at: {} })
})

test('what is right at run time compiles', () => {
  void Article.create({ status: ArticleStatus.Live })
  void Article.create({ status: 'live' })
  void Article.create({ published_at: new Date() })
  void Article.create({ published_at: '2026-01-01 10:00:00' })
  void Article.create({ published_at: null })
  void Article.create({ votes: '3' })
  void Article.create({ is_featured: 1 })
  void Article.create({ price: 9.99 })
  void Article.create({ meta: { a: 1 } })
  void Article.create({ headline: 'Set through the mutator' })
  void Article.create({ body: undefined })
  void Article.create()
  void Article.make({ title: 'x', body: 'y' })
  void Article.firstOrCreate({ title: 'x' }, { body: 'y' })
  void Article.updateOrCreate({ title: 'x' }, { votes: 2 })
  void article.fill({ title: 'x' }).forceFill({ votes: 1 })
  void article.update({ title: 'x' })
  void Article.query().where('id', 1).update({ votes: 3 })
  void article.comments().create({ body: 'Nice' })
  void Article.create(validated)
  void Article.create(row)
  article.fill(row)
  // A date into a column typed as text (a date column without a cast) is formatted when saved.
  void Article.create({ body: new Date() })
  // An expression is written as SQL, for any column.
  void Article.query().where('id', 1).update({ votes: raw('votes + 1') })
  void Article.create({ votes: raw('1'), title: raw("'x'") })
})

declare const withTags: { title: string; body: string | null; tags: string[] }

test('a validated field that is not a column is left out by name', () => {
  // @ts-expect-error tags isn't a column: create() would drop it without a word
  void Article.create(withTags)
  const { tags, ...attributes } = withTags
  void Article.create(attributes)
  void tags
})

test('a model without generated types is as loose as today', () => {
  class Loose extends Model {}
  void Loose.create({ anything: ['goes'], at: new Date() })
  new Loose().fill({ whatever: 1 })
  void new Loose().update({ titel: 'x' })
  void Loose.query().update({ any: 'thing' })
})

class Flag extends Model {
  declare $attributes?: { id: number; is_admin: number; expires: number | null }
  declare $writes?: { is_admin: boolean; expires: Date }
}

test('a boolean for a tinyint(1) column and a Date for a timestamp cast compile', () => {
  void Flag.create({ is_admin: true, expires: new Date() })
  void Flag.query().update({ is_admin: false })
  void Flag.create({ is_admin: 1, expires: 1_767_225_600 })
  // @ts-expect-error still not a list
  void Flag.create({ is_admin: ['x'] })
  // @ts-expect-error still not an object
  void Flag.create({ expires: {} })
  // @ts-expect-error votes is an integer column, not a tinyint(1)
  void Article.create({ votes: true })
})

test('the first argument of firstOrCreate() and its kin is a search: columns only', () => {
  // @ts-expect-error headline is a set mutator's key, not a column to search by
  void Article.firstOrCreate({ headline: 'x' })
  // @ts-expect-error headline is a set mutator's key, not a column to search by
  void Article.firstOrNew({ headline: 'x' })
  // @ts-expect-error headline is a set mutator's key, not a column to search by
  void Article.updateOrCreate({ headline: 'x' }, { body: 'y' })
  // @ts-expect-error headline is a set mutator's key, not a column to search by
  void Article.query().createOrFirst({ headline: 'x' })
  // the second argument is still a write
  void Article.firstOrCreate({ title: 'x' }, { headline: 'y' })
  void Article.query().updateOrCreate({ title: 'x' }, { headline: 'y' })
  void Article.firstOrCreate(validated)
  void Article.firstOrCreate(row)
})
