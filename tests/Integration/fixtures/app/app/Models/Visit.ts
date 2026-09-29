import { Model } from '@orieljs/framework'

export class Visit extends Model {
  protected override fillable: string[] = ['path']
}
