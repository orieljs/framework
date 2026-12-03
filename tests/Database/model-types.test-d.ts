import type {} from './fixtures/types-app/types/models'
import type { Builder, Column, ModelBuilder } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'
import { Article, ArticleStatus } from './fixtures/types-app/app/Models/Article'
import { Book } from './fixtures/types-app/app/Models/Book'

// Article declares no attributes: every type below comes from the generated fixtures/types-app/types/models.d.ts,
// which TypeGenerator.test.ts proves is exactly what `oriel model:types` writes.

test('attributes are typed on the instance', () => {
  const article = new Article()
  expectTypeOf(article.title).toEqualTypeOf<string>()
  expectTypeOf(article.body).toEqualTypeOf<string | null>()
  expectTypeOf(article.status).toEqualTypeOf<'draft' | 'live'>()
  expectTypeOf(article.published_at).toEqualTypeOf<Date | null>()
  expectTypeOf(article.is_featured).toEqualTypeOf<boolean>()
  expectTypeOf(article.price).toEqualTypeOf<string>()
  expectTypeOf(article.excerpt).toEqualTypeOf<string>()
  // @ts-expect-error not a column
  void article.titel
})

test('column names are checked on the builder', () => {
  expectTypeOf<Column<Article>>().toEqualTypeOf<
    | 'id' | 'title' | 'body' | 'status' | 'published_at' | 'meta' | 'votes' | 'price' | 'is_featured' | 'created_at' | 'updated_at'
    | `${string}.${string}`
  >()
  Article.where('title', 'Hello')
  Article.query().where('types_articles.title', 'Hello').orderBy('published_at')
  // @ts-expect-error titel is not a column of Article
  Article.where('titel', 'Hello')
  // @ts-expect-error titel is not a column of Article
  Article.query().where('titel', 'Hello')
  // @ts-expect-error titel is not a column of Article
  Article.query().orderBy('titel')
  expectTypeOf<Parameters<Builder<Article>['whereNull']>[0]>().toMatchTypeOf<Column<Article> | object>()
})

test('static scope proxies are typed from the generated namespace', () => {
  expectTypeOf(Article.published()).toEqualTypeOf<ModelBuilder<typeof Article>>()
  expectTypeOf(Article.ofStatus(ArticleStatus.Live).first()).toEqualTypeOf<Promise<Article | undefined>>()
  // @ts-expect-error ofStatus needs a status
  Article.ofStatus()
})

test('an accessor over a column types the attribute as its return type; writes keep the column type', () => {
  expectTypeOf(new Book().pages).toEqualTypeOf<string>()
  void Book.create({ pages: 3 })
})
