import type {} from './fixtures/types-app/types/models'
import type { ModelBuilder } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'

// Article's attributes come from the generated fixtures/types-app/types/models.d.ts (see model-types.test-d.ts).

test("whereLike() and its variants check the model's column names", () => {
  expectTypeOf(Article.whereLike('title', '%a%')).toEqualTypeOf<ModelBuilder<typeof Article>>()
  expectTypeOf(Article.whereNotLike('title', '%a%', true)).toEqualTypeOf<ModelBuilder<typeof Article>>()
  Article.query().whereLike('types_articles.title', '%a%').orWhereLike('body', '%a%').whereNotLike('title', 'b%').orWhereNotLike('body', 'c%', true)
  // @ts-expect-error titel is not a column of Article
  Article.whereLike('titel', '%a%')
  // @ts-expect-error titel is not a column of Article
  Article.query().orWhereNotLike('titel', '%a%')
  // @ts-expect-error the pattern is a string
  Article.whereLike('title', 5)
})
