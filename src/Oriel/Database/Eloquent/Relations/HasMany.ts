import type { EloquentCollection } from '../Collection'
import type { Model } from '../Model'
import { HasOneOrMany } from './HasOneOrMany'

/** post.comments(): many related rows hold the parent's key. */
export class HasMany<R extends Model, P extends Model = Model> extends HasOneOrMany<R, P, EloquentCollection<R>> {
  async getResults(): Promise<EloquentCollection<R>> {
    const key = this.getParentKey()
    return key === null || key === undefined ? this.getRelated().newCollection<R>() : this.get()
  }

  initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, this.getRelated().newCollection<R>())
    return models
  }

  match(models: P[], results: R[], relation: string): P[] {
    const dictionary = this.buildDictionary(results)
    for (const model of models) {
      const children = this.applyInverseRelationToMany(dictionary.get(String(model.getAttribute(this.localKey))) ?? [], model)
      model.setRelation(relation, this.getRelated().newCollection(children))
    }
    return models
  }
}
