import type {} from './fixtures/types-app/types/models'
import type { ModelBuilder } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'

// Article's attributes come from the generated fixtures/types-app/types/models.d.ts (see model-types.test-d.ts).

test("the date where clauses check the model's column names", () => {
  expectTypeOf(Article.whereDate('published_at', '2026-01-05')).toEqualTypeOf<ModelBuilder<typeof Article>>()
  expectTypeOf(Article.whereYear('published_at', '>=', 2026)).toEqualTypeOf<ModelBuilder<typeof Article>>()
  Article.whereTime('published_at', '12:00:00').whereDay('created_at', 5).whereMonth('types_articles.updated_at', new Date())
  Article.query().whereDate('published_at', '>', new Date()).orWhereDate('created_at', '2026-01-01').orWhereTime('updated_at', '<', '09:00:00')
    .orWhereDay('published_at', '<', 10).orWhereMonth('published_at', 12).orWhereYear('published_at', 2025)
  // @ts-expect-error publishd_at is not a column of Article
  Article.whereDate('publishd_at', '2026-01-05')
  // @ts-expect-error publishd_at is not a column of Article
  Article.query().orWhereYear('publishd_at', 2026)
  // @ts-expect-error a date clause takes a value
  Article.whereDate('published_at')
})
