import { Model } from '@orieljs/database'
import { User } from './User'

export class Post extends Model {
  declare id: number
  declare user_id: number
  declare title: string
  declare slug: string

  protected override table = 'app_posts'
  protected override fillable = ['title', 'slug', 'user_id']
  protected override softDeletes = true

  author() {
    return this.belongsTo(User, 'user_id', 'id', 'author')
  }

  user() {
    return this.belongsTo(User)
  }
}
