import { Model } from '@orieljs/database'
import { Article } from './Article'

/** No attribute declarations: their types come from ../../types/models.d.ts (oriel model:types). */
export class Comment extends Model {
  protected override table = 'types_comments'
  protected override fillable = ['article_id', 'body']

  article() {
    return this.belongsTo(Article)
  }
}
