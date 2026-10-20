import { Model, type CastDefinition } from '@orieljs/framework'
import { User } from './User'

export class Order extends Model {
  protected override fillable: string[] = ['user_id', 'name', 'price']
  protected override casts: Readonly<Record<string, CastDefinition>> = { shipped_at: 'datetime' }

  user() {
    return this.belongsTo(User)
  }
}
