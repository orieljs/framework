import type {} from './fixtures/types-app/types/models'
import { Model, type EloquentCollection } from '@orieljs/database'
import { test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'

// Article and Comment declare no attributes: their types come from the generated fixtures/types-app/types/models.d.ts.

declare const article: Article
declare const articles: EloquentCollection<Article>
declare const name: string

test('a misspelt relation fails', () => {
  // @ts-expect-error not a relation
  void Article.with('coments')
  // @ts-expect-error not a relation
  void Article.query().with(['comments', 'coments'])
  // @ts-expect-error not a relation
  void Article.query().with({ coments: (query) => query })
  // @ts-expect-error not a relation
  void Article.has('coments')
  // @ts-expect-error not a relation
  void Article.query().whereHas('coments')
  // @ts-expect-error not a relation
  void Article.query().doesntHave('coments')
  // @ts-expect-error not a relation
  void Article.withCount('coments')
  // @ts-expect-error not a relation
  void article.load('coments')
  // @ts-expect-error not a relation
  void articles.load('coments')
  // @ts-expect-error not a relation of Comment
  void Article.with('comments.artcle')
  // @ts-expect-error an accessor, not a relation
  void Article.with('excerpt')
  // @ts-expect-error a Model method, not a relation
  void Article.with('newQuery')
})

test('every form right at run time compiles', () => {
  void Article.with('comments')
  void Article.with('comments.article')
  void Article.with('comments.article.comments')
  void Article.with('comments:id,body')
  void Article.query().with(['comments', 'comments.article'])
  void Article.query().with({ comments: (query) => query.latest() })
  void Article.withCount('comments')
  void Article.query().withCount('comments as approved_count')
  void Article.query().withCount({ 'comments as recent': (query) => query.where('id', '>', 1) })
  void Article.withSum('comments', 'id')
  void Article.query().has('comments', '>=', 3)
  void Article.query().has('comments.article')
  void Article.query().whereHas('comments', (query) => query.where('body', 'like', '%x%'))
  void article.load('comments')
  void article.loadMissing('comments.article')
  void article.loadCount('comments')
  void articles.load('comments')
  void Article.with(name)
  void Article.has(name)
  void article.load(name)
})

test('a model without generated types is as loose as today', () => {
  class Loose extends Model {}
  void Loose.with('anything.at.all')
  void Loose.query().has('whatever')
  void new Loose().load({ any: (query) => query })
  void Loose.withCount('things as many')
})
