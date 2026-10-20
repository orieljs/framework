import { Model } from '@orieljs/framework'

export class Image extends Model {
  protected override fillable: string[] = ['url']

  imageable() {
    return this.morphTo('imageable')
  }
}
