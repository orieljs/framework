import type { ModelInstance, QueryBuilder, Row } from '@orieljs/contracts'
import { AuthenticatableModel } from '@orieljs/auth'
import { FakeDatabase } from '../Session/support'

/** Every FakeModel subclass stores its rows here, in the table named by `static table`. */
export const db = new FakeDatabase()

type FakeModelClass<M> = { new (): M; table: string }

/** Wraps the fake table query so that first()/get()/find() return model instances (like the real Model builder). */
function modelQuery<M extends FakeModel>(model: FakeModelClass<M>): QueryBuilder<M> {
  const query = db.table(model.table)
  const hydrate = (row: Row | undefined): M | undefined => {
    if (row === undefined) return undefined
    const instance = new model()
    instance.attributes = { ...row }
    instance.exists = true
    return instance
  }
  const proxy: QueryBuilder<M> = new Proxy(query as unknown as QueryBuilder<M>, {
    get(target, property, receiver) {
      if (property === 'first') return async () => hydrate(await (query as QueryBuilder<Row>).first())
      if (property === 'find') return async (id: unknown) => hydrate(await (query as QueryBuilder<Row>).where('id', id).first())
      const value = Reflect.get(target, property, receiver) as unknown
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        const result = (value as (...a: unknown[]) => unknown).apply(target, args)
        return result === target ? proxy : result
      }
    },
  })
  return proxy
}

/** A tiny Active Record over FakeDatabase implementing the ModelInstance contract (Auth never imports Database). */
export class FakeModel implements ModelInstance {
  static table = 'users'
  exists = false
  timestamps = true
  saves = 0
  attributes: Row = {}

  static query<M extends FakeModel>(this: FakeModelClass<M>): QueryBuilder<M> {
    return modelQuery(this)
  }
  static async find<M extends FakeModel>(this: FakeModelClass<M>, id: unknown): Promise<M | undefined> {
    return modelQuery(this).where('id', id).first()
  }
  static async findOrFail<M extends FakeModel>(this: FakeModelClass<M>, id: unknown): Promise<M> {
    const found = await modelQuery(this).where('id', id).first()
    if (found === undefined) throw new Error(`No query results for model [${this.name}] ${String(id)}`)
    return found
  }
  static async create<M extends FakeModel>(this: FakeModelClass<M>, attributes: Row): Promise<M> {
    const instance = new this()
    instance.fill(attributes)
    await instance.save()
    return instance
  }

  getKey(): unknown { return this.attributes.id }
  getKeyName(): string { return 'id' }
  getTable(): string { return (this.constructor as typeof FakeModel).table }
  getRouteKey(): unknown { return this.getKey() }
  getRouteKeyName(): string { return 'id' }
  getMorphClass(): string { return this.constructor.name }
  getAttribute<T = unknown>(key: string): T { return this.attributes[key] as T }
  setAttribute(key: string, value: unknown): this { this.attributes[key] = value; return this }
  fill(attributes: Row): this { Object.assign(this.attributes, attributes); return this }
  async save(): Promise<boolean> {
    this.saves++
    const table = db.table(this.getTable())
    if (this.exists) await table.where('id', this.getKey()).update({ ...this.attributes })
    else {
      const { id: _id, ...values } = this.attributes
      this.attributes.id = await table.insertGetId(values)
      this.exists = true
    }
    return true
  }
  async delete(): Promise<boolean> { await db.table(this.getTable()).where('id', this.getKey()).delete(); this.exists = false; return true }
  async refresh(): Promise<this> {
    Object.assign(this.attributes, await db.table(this.getTable()).where('id', this.getKey()).first())
    return this
  }
  toArray(): Row { return { ...this.attributes } }
  toJSON(): Row { return this.toArray() }
}

export class User extends AuthenticatableModel(FakeModel) {
  static override table = 'users'
}

export class Admin extends AuthenticatableModel(FakeModel) {
  static override table = 'admins'
}

/** A bcrypt hash of 'secret' with cost 4 (fast), made by PHP's password_hash(). */
export const SECRET_HASH = '$2y$04$Y.28TVBNUlY9GBqtH97dq.nxNrkjXTOsDQ3IsT4EOUat8aIFik0QG'

export async function createUser(attributes: Row = {}): Promise<User> {
  return User.create({ name: 'Ann', email: 'ann@example.com', password: SECRET_HASH, remember_token: null, ...attributes })
}

export function resetDatabase(): void {
  db.tables = {}
  db.sequences = {}
}
