import { Model } from '@orieljs/framework'
import { User } from './User'

export class Role extends Model {
  protected override fillable: string[] = ['name']

  users() {
    return this.belongsToMany(User)
  }
}
