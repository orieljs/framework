import { Model } from '@orieljs/database'
import { Book } from './Book'

/** No attribute declarations: their types come from ../../types/models.d.ts (oriel model:types). */
export class Author extends Model {
  protected override table = 'types_authors'
  protected override visible = ['id', 'name', 'books']

  books() {
    return this.hasMany(Book)
  }

  latestBook() {
    return this.hasOne(Book)
  }
}
