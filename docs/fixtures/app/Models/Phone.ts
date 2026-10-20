import { Model } from '@orieljs/framework'
import { User } from './User'

export class Phone extends Model {
  protected override fillable: string[] = ['number']

  user() {
    return this.belongsTo(User)
  }
}
