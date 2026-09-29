import type { Model } from '../Model'
import { HasMany } from './HasMany'

/** post.comments() → morphMany(Comment, 'commentable'): comments.commentable_id + commentable_type = 'Post'. */
export class MorphMany<R extends Model, P extends Model = Model> extends HasMany<R, P> {
  /**
   * @param morphType the qualified type column ('comments.commentable_type')
   * @param foreignKey the qualified id column ('comments.commentable_id')
   */
  constructor(related: R, parent: P, morphType: string, foreignKey: string, localKey: string) {
    super(related, parent, foreignKey, localKey, { type: morphType, value: parent.getMorphClass() })
  }
}
