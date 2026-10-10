import { ClassRegistry as ClassRegistryToken, type ModelInstance, type QueryBuilder, type Row } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ClassRegistry } from '@orieljs/support'

/** A root container with a ClassRegistry, like the Application binds. */
export function makeContainer(): { container: Container; registry: ClassRegistry } {
  const container = new Container()
  const registry = new ClassRegistry()
  container.instance(ClassRegistryToken, registry)
  return { container, registry }
}

const tables = new WeakMap<object, Map<unknown, Row>>()
function rowsOf(cls: object): Map<unknown, Row> {
  let rows = tables.get(cls)
  if (!rows) tables.set(cls, (rows = new Map()))
  return rows
}

function findRow<M extends FakeModel>(cls: new () => M, id: unknown): M | undefined {
  const row = rowsOf(cls).get(id)
  if (!row) return undefined
  const model = new cls()
  model.attributes = { ...row }
  model.exists = true
  return model
}

/** A tiny in-memory model implementing the ModelInstance/ModelStatic contracts (find only). */
export class FakeModel implements ModelInstance {
  exists = false
  attributes: Row = {}

  static async create<M extends FakeModel>(this: new () => M, attributes: Row): Promise<M> {
    const model = new this()
    model.attributes = { ...attributes }
    model.exists = true
    rowsOf(this).set(attributes.id, { ...attributes })
    return model
  }

  static async find<M extends FakeModel>(this: new () => M, id: unknown): Promise<M | undefined> {
    return findRow(this, id)
  }

  static async findOrFail<M extends FakeModel>(this: (new () => M) & { find(id: unknown): Promise<M | undefined> }, id: unknown): Promise<M> {
    const model = await this.find(id)
    if (!model) throw new Error(`missing ${String(id)}`)
    return model
  }

  static query(): QueryBuilder<never> {
    throw new Error('FakeModel.query() is not supported')
  }

  static forget(this: object, id: unknown): void {
    rowsOf(this).delete(id)
  }

  getKey(): unknown {
    return this.attributes.id
  }
  getKeyName(): string {
    return 'id'
  }
  getTable(): string {
    return `${this.constructor.name.toLowerCase()}s`
  }
  getMorphClass(): string {
    return this.constructor.name
  }
  getRouteKey(): unknown {
    return this.getKey()
  }
  getRouteKeyName(): string {
    return 'id'
  }
  getAttribute<T = unknown>(key: string): T {
    return this.attributes[key] as T
  }
  setAttribute(key: string, value: unknown): this {
    this.attributes[key] = value
    return this
  }
  fill(attributes: Row): this {
    Object.assign(this.attributes, attributes)
    return this
  }
  async save(): Promise<boolean> {
    this.exists = true
    rowsOf(this.constructor).set(this.getKey(), { ...this.attributes })
    return true
  }
  async delete(): Promise<boolean> {
    rowsOf(this.constructor).delete(this.getKey())
    this.exists = false
    return true
  }
  async refresh(): Promise<this> {
    return this
  }
  toArray(): Row {
    return { ...this.attributes }
  }
  toJSON(): Row {
    return this.toArray()
  }
}

export class User extends FakeModel {}
export class Podcast extends FakeModel {}

/** A model with a global scope, like soft deletes: find() skips trashed rows, withoutGlobalScopes().find() doesn't. */
export class Episode extends FakeModel {
  static readonly trashed = new Set<unknown>()

  static override async find<M extends FakeModel>(this: new () => M, id: unknown): Promise<M | undefined> {
    return Episode.trashed.has(id) ? undefined : findRow(this, id)
  }

  static withoutGlobalScopes<M extends FakeModel>(this: new () => M): { find(id: unknown): Promise<M | undefined> } {
    return { find: async (id) => findRow(this, id) }
  }
}
