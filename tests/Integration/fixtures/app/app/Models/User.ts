import { AuthenticatableModel, HasApiTokens, Model, Notifiable, type CastDefinition } from '@orieljs/framework'
import { Post } from './Post'

export class User extends HasApiTokens(Notifiable(AuthenticatableModel(Model))) {
  protected override fillable: string[] = ['name', 'email', 'password']
  protected override hidden: string[] = ['password', 'remember_token']
  protected override casts: Readonly<Record<string, CastDefinition>> = { email_verified_at: 'datetime' }

  posts() {
    return this.hasMany(Post)
  }
}
