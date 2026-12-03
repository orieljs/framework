import { Model } from '@orieljs/database'
import { Author } from './Author'

/** No attribute declarations: their types come from ../../types/models.d.ts (oriel model:types). */
export class Book extends Model {
  protected override table = 'types_books'
  protected override appends = ['label']
  protected override hidden = ['author_id']

  getLabelAttribute(): string {
    return `${String(this.getAttribute('title'))} (book)`
  }

  /** An accessor over the pages column: reading it, and its JSON, give this. */
  getPagesAttribute(value: number): string {
    return `${value} pages`
  }

  author() {
    return this.belongsTo(Author)
  }

  coAuthor() {
    return this.belongsTo(Author, 'co_author_id')
  }
}
