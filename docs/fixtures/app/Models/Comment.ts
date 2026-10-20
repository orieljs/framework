import { Model } from '@orieljs/framework'
import { Post } from './Post'

export class Comment extends Model {
  protected override fillable: string[] = ['body', 'votes']

  post() {
    return this.belongsTo(Post)
  }
}
