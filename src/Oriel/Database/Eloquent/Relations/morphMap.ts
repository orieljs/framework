import { ClassRegistry } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { LogicError } from '../../errors'
import type { Model } from '../Model'

const aliases = new Map<string, typeof Model>()
const booted = new Map<string, typeof Model>()
/** The Model base class, handed over by Model.ts once it is defined (importing it here would be a circular import). */
let modelBase: typeof Model | undefined

export function setModelBaseClass(base: typeof Model): void {
  modelBase = base
}

/**
 * The morph map: the value stored in `*_type` columns for each model class (Laravel's Relation::morphMap()).
 * Without an entry the class name is stored ('Post'). Returns the current map.
 */
export function morphMap(map?: Record<string, typeof Model>, merge = true): Record<string, typeof Model> {
  if (map) {
    if (!merge) aliases.clear()
    for (const [alias, model] of Object.entries(map)) aliases.set(alias, model)
  }
  return Object.fromEntries(aliases)
}

/** The model class for a morph map alias, if mapped. */
export function getMorphedModel(alias: string): typeof Model | undefined {
  return aliases.get(alias)
}

/** The morph map alias of a class, if mapped. */
export function getMorphAlias(model: typeof Model): string | undefined {
  for (const [alias, candidate] of aliases) if (candidate === model) return alias
  return undefined
}

/** Remembers a booted model class by name, so morphTo can find it without a morph map entry. */
export function rememberModelClass(model: typeof Model): void {
  booted.set(model.name, model)
}

/** The class for a stored morph type: the morph map, then the ClassRegistry (discovered models), then booted models. */
export function resolveMorphClass(type: string): typeof Model {
  const mapped = aliases.get(type)
  if (mapped) return mapped
  const container = currentContainer()
  if (container?.bound(ClassRegistry)) {
    const registry = container.make(ClassRegistry)
    if (registry.has(type)) {
      const cls = registry.resolve(type)
      if (!modelBase || !(cls.prototype instanceof modelBase)) throw new LogicError(`Class [${type}] is not a model, so it can't be the type of a morphTo relation.`)
      return cls as unknown as typeof Model
    }
  }
  const known = booted.get(type)
  if (known) return known
  throw new LogicError(`Class [${type}] not found for a morphTo relation. Add it to Relation.morphMap().`)
}
