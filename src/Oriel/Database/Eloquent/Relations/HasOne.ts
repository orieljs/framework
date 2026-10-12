import type { Model } from '../Model'
import { HasOneOrMany } from './HasOneOrMany'

/** user.profile(): one related row holds the parent's key. */
export class HasOne<R extends Model, P extends Model = Model> extends HasOneOrMany<R, P, R | null> {
  async getResults(): Promise<R | null> {
    const key = this.getParentKey()
    if (key === null || key === undefined) return null
    return (await this.first()) ?? null
  }

  initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, null)
    return models
  }

  match(models: P[], results: R[], relation: string): P[] {
    const dictionary = this.buildDictionary(results)
    for (const model of models) {
      model.setRelation(relation, this.applyInverseRelationToModel(dictionary.get(String(model.getAttribute(this.localKey)))?.[0] ?? null, model))
    }
    return models
  }
}
