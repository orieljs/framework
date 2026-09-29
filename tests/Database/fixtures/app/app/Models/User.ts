import { Model } from '@orieljs/database'
import { Post } from './Post'
import { Role } from './Role'

export class User extends Model {
  declare id: number
  declare name: string
  declare email: string
  declare is_admin: boolean

  protected override table = 'app_users'
  protected override fillable = ['name', 'email']
  protected override hidden = ['is_admin']
  protected override casts = { is_admin: 'boolean' } as const

  posts() {
    return this.hasMany(Post)
  }

  roles() {
    return this.belongsToMany(Role, 'app_role_user')
  }
}
