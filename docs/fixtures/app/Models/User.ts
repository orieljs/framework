import { AuthenticatableModel, Authorizable, HasApiTokens, Model, Notifiable, type CastDefinition, type HasFactory } from '@orieljs/framework'
import type UserFactory from '../../database/factories/UserFactory'
import { Image } from './Image'
import { Phone } from './Phone'
import { Post } from './Post'
import { Role } from './Role'

export class User extends HasApiTokens(Notifiable(Authorizable(AuthenticatableModel(Model)))) {
  declare static factory: HasFactory<UserFactory>

  protected override fillable: string[] = ['name', 'email', 'password']
  protected override hidden: string[] = ['password', 'remember_token']
  protected override casts: Readonly<Record<string, CastDefinition>> = { email_verified_at: 'datetime' }

  posts() {
    return this.hasMany(Post, 'author_id')
  }

  phone() {
    return this.hasOne(Phone)
  }

  roles() {
    return this.belongsToMany(Role)
  }

  image() {
    return this.morphOne(Image, 'imageable')
  }
}
