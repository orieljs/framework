import { Model } from '@orieljs/database'

export class Role extends Model {
  declare id: number
  declare name: string

  protected override table = 'app_roles'
  protected override fillable = ['name']
}
