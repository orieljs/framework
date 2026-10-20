import { Model, type Builder, type CastDefinition, type HasFactory } from '@orieljs/framework'
import type PostFactory from '../../database/factories/PostFactory'
import { Comment } from './Comment'
import { Image } from './Image'
import { User } from './User'

export class Post extends Model {
  declare static factory: HasFactory<PostFactory>

  protected override fillable: string[] = ['title', 'slug', 'body']
  protected override casts: Readonly<Record<string, CastDefinition>> = { published_at: 'datetime' }

  author() {
    return this.belongsTo(User, 'author_id')
  }

  comments() {
    return this.hasMany(Comment)
  }

  image() {
    return this.morphOne(Image, 'imageable')
  }

  static scopePublished(query: Builder<Post>) {
    return query.whereNotNull('published_at')
  }
}
