import type { Class, ClassRegistry, ModelInstance, ModelStatic } from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import { LiveError } from './errors'
import { isTemporaryFileData, TemporaryUploadedFile } from './TemporaryUploadedFile'

/** A JSON value as it travels in a snapshot. Non-scalars are Livewire-style tuples: [value, { s: '<synth>', … }]. */
export type Dehydrated = null | boolean | number | string | [unknown, SynthMeta]
export interface SynthMeta {
  s: 'u' | 'arr' | 'obj' | 'dt' | 'mdl' | 'elcln' | 'clctn' | 'fil'
  class?: string
  key?: unknown
  keys?: unknown[]
}

/** The same structural model check as Queue's serialization: what the ModelInstance contract guarantees. */
export function isModel(value: unknown): value is ModelInstance {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.getKey === 'function' &&
    typeof candidate.getKeyName === 'function' &&
    typeof candidate.getTable === 'function' &&
    typeof candidate.exists === 'boolean'
  )
}

const isPlainObject = (value: object): boolean => {
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const isTuple = (value: unknown): value is [unknown, SynthMeta] =>
  Array.isArray(value) &&
  value.length === 2 &&
  typeof value[1] === 'object' &&
  value[1] !== null &&
  !Array.isArray(value[1]) &&
  typeof (value[1] as Partial<SynthMeta>).s === 'string'

/** The registry name of a model class, registering it under its class name the first time (as Queue does). */
function classNameOf(registry: ClassRegistry, cls: Class<unknown>): string {
  return registry.nameOf(cls) ?? registry.register(cls)
}

/**
 * Encodes one public property value for the snapshot. Only primitives, arrays, plain objects, Dates, saved models,
 * collections and temporary uploads are allowed (spec §5.2): anything else throws a LiveError naming the property.
 */
export function dehydrate(value: unknown, registry: ClassRegistry, path: string, seen: Set<object> = new Set()): Dehydrated {
  switch (typeof value) {
    case 'undefined':
      return [null, { s: 'u' }]
    case 'string':
    case 'boolean':
      return value
    case 'number':
      if (!Number.isFinite(value)) throw new LiveError(`Property [${path}] is ${value}: Live state must be JSON (finite numbers only).`)
      return value
    case 'bigint':
    case 'symbol':
    case 'function':
      throw new LiveError(`Property [${path}] holds a ${typeof value}: Live state may only hold primitives, arrays, plain objects, Dates, models and collections.`)
  }
  if (value === null) return null
  const object = value as object
  if (seen.has(object)) throw new LiveError(`Property [${path}] contains a circular reference.`)
  seen.add(object)
  try {
    if (object instanceof Date) return [object.toISOString(), { s: 'dt' }]
    if (object instanceof TemporaryUploadedFile) return [object.toData(), { s: 'fil' }]
    if (Array.isArray(object)) return [object.map((item, i) => dehydrate(item, registry, `${path}.${i}`, seen)), { s: 'arr' }]
    if (isModel(object)) {
      const name = classNameOf(registry, object.constructor as Class<unknown>)
      if (!object.exists) throw new LiveError(`Property [${path}] holds an unsaved [${name}] model: only saved models can be kept between requests.`)
      return [null, { s: 'mdl', class: name, key: object.getKey() }]
    }
    if (object instanceof Collection) {
      const items = object.all() as unknown[]
      const first = items[0]
      if (items.length > 0 && isModel(first) && items.every((item) => isModel(item) && item.constructor === first.constructor)) {
        for (const [i, item] of items.entries()) {
          if (!(item as ModelInstance).exists) throw new LiveError(`Property [${path}.${i}] holds an unsaved model.`)
        }
        const name = classNameOf(registry, first.constructor as Class<unknown>)
        return [null, { s: 'elcln', class: name, keys: items.map((item) => (item as ModelInstance).getKey()) }]
      }
      // A subclass (an empty Eloquent collection, an app's own) keeps its class, so it comes back as itself.
      const meta: SynthMeta = object.constructor === Collection ? { s: 'clctn' } : { s: 'clctn', class: classNameOf(registry, object.constructor as Class<unknown>) }
      return [items.map((item, i) => dehydrate(item, registry, `${path}.${i}`, seen)), meta]
    }
    if (isPlainObject(object)) {
      const out: Record<string, Dehydrated> = {}
      for (const [key, item] of Object.entries(object)) out[key] = dehydrate(item, registry, `${path}.${key}`, seen)
      return [out, { s: 'obj' }]
    }
    const type = (object.constructor as { name?: string } | undefined)?.name || 'object'
    throw new LiveError(
      `Property [${path}] holds a [${type}] instance: Live state may only hold primitives, arrays, plain objects, Dates, models and collections.`,
    )
  } finally {
    seen.delete(object)
  }
}

function modelClass(registry: ClassRegistry, name: unknown): ModelStatic {
  if (typeof name !== 'string' || !registry.has(name)) throw new LiveError(`Unable to hydrate the [${String(name)}] model: it is not registered.`)
  return registry.resolve(name) as unknown as ModelStatic
}

function collectionClass(registry: ClassRegistry, name: string): new (items: unknown[]) => Collection<unknown> {
  const cls = registry.has(name) ? registry.resolve(name) : undefined
  if (typeof cls !== 'function' || !(cls.prototype instanceof Collection)) throw new LiveError(`Unable to hydrate the [${name}] collection: it is not registered.`)
  return cls as unknown as new (items: unknown[]) => Collection<unknown>
}

/** A model that makes the collection its queries return (Database's newCollection(): the Eloquent collection). */
type CollectingModel = ModelInstance & { newCollection?(models: ModelInstance[]): Collection<ModelInstance> }

/** Decodes one snapshot value. Models are re-fetched (a missing row throws the database's ModelNotFound error). */
export async function hydrate(value: unknown, registry: ClassRegistry): Promise<unknown> {
  if (!isTuple(value)) return value
  const [inner, meta] = value
  switch (meta.s) {
    case 'u':
      return undefined
    case 'dt':
      return new Date(String(inner))
    case 'arr':
      return Promise.all((inner as unknown[]).map((item) => hydrate(item, registry)))
    case 'clctn': {
      const items = await Promise.all((inner as unknown[]).map((item) => hydrate(item, registry)))
      return meta.class === undefined ? new Collection(items) : new (collectionClass(registry, meta.class))(items)
    }
    case 'obj': {
      const out: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(inner as Record<string, unknown>)) {
        // JSON.parse makes `__proto__` an own key: define it as data so it can't swap the prototype.
        Object.defineProperty(out, key, { value: await hydrate(item, registry), enumerable: true, writable: true, configurable: true })
      }
      return out
    }
    case 'mdl':
      return modelClass(registry, meta.class).findOrFail(meta.key)
    case 'fil':
      if (!isTemporaryFileData(inner)) throw new LiveError('Unable to hydrate a temporary upload: its data is incomplete.')
      return new TemporaryUploadedFile(inner)
    case 'elcln': {
      const cls = modelClass(registry, meta.class)
      const keys = meta.keys ?? []
      const model = new cls() as CollectingModel
      const keyName = model.getKeyName()
      const found = [...((await cls.query().whereIn(keyName, keys).get()) as Iterable<ModelInstance>)]
      const byKey = new Map(found.map((item) => [String(item.getKey()), item]))
      const models = keys.map((key) => byKey.get(String(key))).filter((item) => item !== undefined)
      return model.newCollection ? model.newCollection(models) : new Collection(models)
    }
  }
  throw new LiveError(`Unknown snapshot value type [${String(meta.s)}].`)
}
