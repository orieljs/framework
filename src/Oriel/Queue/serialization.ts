import { Buffer } from 'node:buffer'
import type { Class, ClassRegistry, ModelInstance, ModelStatic } from '@orieljs/contracts'
import { JobClassNotFoundError, JobSerializationError, MissingModelError } from './errors'

/** JSON-safe encoded value. Tagged objects carry `__oriel`. */
export type Encoded = null | boolean | number | string | Encoded[] | { [key: string]: Encoded }

const TAG = '__oriel'

interface Finds {
  find(id: unknown): Promise<unknown>
}

/** Database's Model has a static withoutGlobalScopes() (not on the ModelStatic contract), hence the structural check. */
interface ScopedModelStatic {
  withoutGlobalScopes?(): Finds
}

/** The Database Model members a queued model is stored and restored with, read structurally (not on the contract). */
interface QueueableModel extends ModelInstance {
  getRelations?(): Record<string, unknown>
  getConnectionName?(): string | undefined
  setConnection?(name: string): QueueableModel
  newQueryWithoutScopes?(): Finds
  loadMissing?(...relations: string[]): Promise<unknown>
  load?(...relations: string[]): Promise<unknown>
}

/** Structural model check: what the ModelInstance contract guarantees. */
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

const isModelList = (value: unknown): value is Iterable<QueueableModel> =>
  typeof value === 'object' && value !== null && !isModel(value) && typeof (value as Partial<Iterable<unknown>>)[Symbol.iterator] === 'function'

/**
 * Laravel's getQueueableRelations(): the names of the model's loaded relations, nested ones as dotted paths
 * (`comments`, `comments.user`). A relation counts only when the model has a method of that name, and a loaded
 * collection adds the paths all of its models share. A model met again further down (a child pointing back at its
 * parent) adds nothing, as Laravel's withoutRecursion() does.
 */
function queueableRelations(model: ModelInstance, visiting: Set<object> = new Set()): string[] {
  if (visiting.has(model)) return []
  visiting.add(model)
  try {
    const relations: string[] = []
    for (const [name, value] of Object.entries((model as QueueableModel).getRelations?.() ?? {})) {
      if (typeof (model as unknown as Record<string, unknown>)[name] !== 'function') continue
      relations.push(name)
      for (const nested of nestedRelations(value, visiting)) relations.push(`${name}.${nested}`)
    }
    return [...new Set(relations)]
  } finally {
    visiting.delete(model)
  }
}

function nestedRelations(value: unknown, visiting: Set<object>): string[] {
  if (isModel(value)) return queueableRelations(value, visiting)
  if (!isModelList(value)) return []
  const members = [...value].filter(isModel).map((member) => queueableRelations(member, visiting))
  if (members.length === 0) return []
  return members.reduce((shared, next) => shared.filter((path) => next.includes(path)))
}

/**
 * Laravel's restoreModel(): the row is read again without global scopes (newQueryForRestoration, so a soft-deleted
 * model still reaches the job), from the connection the model was read from when it named one.
 */
async function findForRestoration(model: ModelStatic & ScopedModelStatic, key: unknown, connection: string | undefined): Promise<unknown> {
  if (connection !== undefined) {
    const instance = new model() as QueueableModel
    if (typeof instance.setConnection === 'function' && typeof instance.newQueryWithoutScopes === 'function') {
      instance.setConnection(connection)
      return instance.newQueryWithoutScopes().find(key)
    }
  }
  const query: Finds = typeof model.withoutGlobalScopes === 'function' ? model.withoutGlobalScopes() : model
  return query.find(key)
}

/**
 * The registry name of a class, registering it under its own name the first time. A name collision (two different
 * classes sharing `constructor.name`) is reported as a JobSerializationError naming the class, so the caller can
 * register it explicitly under a namespaced name.
 */
export function classNameOf(registry: ClassRegistry, cls: Class<unknown>): string {
  const existing = registry.nameOf(cls)
  if (existing !== undefined) return existing
  try {
    return registry.register(cls)
  } catch (error) {
    const name = (cls as { name?: string }).name || 'AnonymousClass'
    throw new JobSerializationError(
      `Cannot register [${name}] in the ClassRegistry: another class is already registered under that name. ` +
        `Register this one explicitly under a namespaced name, e.g. ` +
        `app.make(ClassRegistry).register(${name}, 'Mail.${name}').`,
      { cause: error },
    )
  }
}

export function resolveClass<T = unknown>(registry: ClassRegistry, name: string): Class<T> {
  if (!registry.has(name)) throw new JobClassNotFoundError(name)
  return registry.resolve<T>(name)
}

function isPlainObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Own enumerable string-keyed fields, encoded. `undefined` fields are dropped (JSON would drop them anyway). */
export function serializeFields(target: object, registry: ClassRegistry, path: string, seen: Set<object> = new Set()): Record<string, Encoded> {
  const out: Record<string, Encoded> = {}
  for (const [key, field] of Object.entries(target)) {
    const encoded = serializeValue(field, registry, `${path}.${key}`, seen)
    if (encoded !== undefined) out[key] = encoded
  }
  return out
}

/**
 * Encodes a value for a payload. Models become `{ __oriel: 'model', class, key }`, plus the connection they were read
 * from when they name one and the names of their loaded relations (Laravel's ModelIdentifier); other class instances
 * keep their class name and fields; Date, Map, Set and byte arrays (any ArrayBuffer view, as base64) are tagged.
 * Functions, symbols, bigints, unsaved models and cycles throw.
 */
export function serializeValue(value: unknown, registry: ClassRegistry, path = 'data', seen: Set<object> = new Set()): Encoded | undefined {
  switch (typeof value) {
    case 'undefined':
      return undefined
    case 'string':
    case 'number':
    case 'boolean':
      return value
    case 'bigint':
    case 'symbol':
    case 'function':
      throw new JobSerializationError(`Cannot serialize [${path}]: a ${typeof value} can't be queued. Store plain data instead.`)
  }
  if (value === null) return null
  const object = value as object
  if (seen.has(object)) throw new JobSerializationError(`Cannot serialize [${path}]: it contains a circular reference.`)
  seen.add(object)
  try {
    if (object instanceof Date) return { [TAG]: 'date', value: object.toISOString() }
    if (ArrayBuffer.isView(object)) {
      return { [TAG]: 'bytes', value: Buffer.from(object.buffer, object.byteOffset, object.byteLength).toString('base64') }
    }
    if (Array.isArray(object)) return object.map((item, i) => serializeValue(item, registry, `${path}[${i}]`, seen) ?? null)
    if (object instanceof Map) {
      return {
        [TAG]: 'map',
        entries: [...object.entries()].map(([k, v], i) => [
          serializeValue(k, registry, `${path}<key ${i}>`, seen) ?? null,
          serializeValue(v, registry, `${path}<value ${i}>`, seen) ?? null,
        ]),
      }
    }
    if (object instanceof Set) {
      return { [TAG]: 'set', values: [...object].map((v, i) => serializeValue(v, registry, `${path}<${i}>`, seen) ?? null) }
    }
    if (isModel(object)) {
      const name = classNameOf(registry, object.constructor as Class<unknown>)
      if (!object.exists) {
        throw new JobSerializationError(`Cannot serialize [${path}]: the [${name}] model hasn't been saved, so it has no key to store.`)
      }
      const encoded: { [key: string]: Encoded } = { [TAG]: 'model', class: name, key: serializeValue(object.getKey(), registry, `${path}.key`, seen) ?? null }
      const connection = (object as QueueableModel).getConnectionName?.()
      if (connection !== undefined) encoded.connection = connection
      const relations = queueableRelations(object)
      if (relations.length > 0) encoded.relations = relations
      return encoded
    }
    if (isPlainObject(object)) {
      const fields = serializeFields(object, registry, path, seen)
      return Object.hasOwn(fields, TAG) ? { [TAG]: 'object', value: fields } : fields
    }
    const name = classNameOf(registry, object.constructor as Class<unknown>)
    return { [TAG]: 'instance', class: name, data: serializeFields(object, registry, path, seen) }
  } finally {
    seen.delete(object)
  }
}

/** Restores fields onto a fresh object created from `prototype` (the constructor is never called). */
export async function restoreInstance<T>(prototype: object, fields: Record<string, Encoded>, registry: ClassRegistry): Promise<T> {
  const target = Object.create(prototype) as Record<string, unknown>
  for (const [key, value] of Object.entries(await restoreFields(fields, registry))) {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
  }
  return target as T
}

async function restoreFields(fields: Record<string, Encoded>, registry: ClassRegistry): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(fields)) {
    // JSON.parse makes `__proto__` an own key; assigning it would swap the prototype. Define it as plain data instead.
    Object.defineProperty(out, key, { value: await restoreValue(field, registry), enumerable: true, writable: true, configurable: true })
  }
  return out
}

/**
 * The inverse of serializeValue(). Byte arrays come back as Uint8Array. Models are re-fetched by key without global
 * scopes (Laravel's newQueryForRestoration), so a soft-deleted model still reaches the job, and the relations they had
 * loaded are loaded again (loadMissing, as Laravel); a missing one throws MissingModelError.
 */
export async function restoreValue(value: Encoded, registry: ClassRegistry): Promise<unknown> {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (const item of value) out.push(await restoreValue(item, registry))
    return out
  }
  switch (value[TAG]) {
    case undefined:
      return restoreFields(value, registry)
    case 'object':
      return restoreFields(value.value as Record<string, Encoded>, registry)
    case 'date':
      return new Date(value.value as string)
    case 'bytes':
      return new Uint8Array(Buffer.from(value.value as string, 'base64'))
    case 'map': {
      const map = new Map<unknown, unknown>()
      for (const [k, v] of value.entries as Array<[Encoded, Encoded]>) map.set(await restoreValue(k, registry), await restoreValue(v, registry))
      return map
    }
    case 'set': {
      const set = new Set<unknown>()
      for (const v of value.values as Encoded[]) set.add(await restoreValue(v, registry))
      return set
    }
    case 'model': {
      const name = value.class as string
      const model = resolveClass(registry, name) as unknown as ModelStatic & ScopedModelStatic
      const key = await restoreValue(value.key as Encoded, registry)
      const found = (await findForRestoration(model, key, typeof value.connection === 'string' ? value.connection : undefined)) as QueueableModel | null | undefined
      if (found === undefined || found === null) throw new MissingModelError(name, [key])
      const relations = Array.isArray(value.relations) ? value.relations.map(String) : []
      if (relations.length > 0) await (found.loadMissing ?? found.load)?.call(found, ...relations)
      return found
    }
    case 'instance': {
      const cls = resolveClass(registry, value.class as string)
      return restoreInstance(cls.prototype as object, value.data as Record<string, Encoded>, registry)
    }
    default:
      throw new JobSerializationError(`Unknown encoded value type [${String(value[TAG])}] in a queue payload.`)
  }
}
