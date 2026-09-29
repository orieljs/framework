import type { Model } from '../Model'
import { HasOne } from './HasOne'

/** user.image() → morphOne(Image, 'imageable'): images.imageable_id + imageable_type = 'User'. */
export class MorphOne<R extends Model, P extends Model = Model> extends HasOne<R, P> {
  constructor(related: R, parent: P, morphType: string, foreignKey: string, localKey: string) {
    super(related, parent, foreignKey, localKey, { type: morphType, value: parent.getMorphClass() })
  }
}
