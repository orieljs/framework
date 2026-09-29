import type { Authenticatable, Credentials, Hasher, ModelInstance, ModelStatic, UserProvider } from '@orieljs/contracts'
import { equals } from './equals'

/**
 * A model class for the provider. Typed loosely on purpose: model statics are usually `this`-generic, so
 * `typeof User` only matches ModelStatic<ModelInstance>. Instances must implement Authenticatable at runtime
 * (e.g. through AuthenticatableModel).
 */
export type AuthModel = ModelStatic

/**
 * Laravel's EloquentUserProvider over the ModelStatic contract. Credentials whose key contains "password" are never
 * used in the query; they are checked with the Hasher.
 */
export class EloquentUserProvider implements UserProvider {
  constructor(
    readonly hasher: Hasher,
    readonly model: AuthModel,
  ) {}

  async retrieveById(id: unknown): Promise<Authenticatable | undefined> {
    return ((await this.model.find(id)) ?? undefined) as Authenticatable | undefined
  }

  async retrieveByToken(id: unknown, token: string): Promise<Authenticatable | undefined> {
    const user = await this.retrieveById(id)
    const rememberToken = user?.getRememberToken()
    return user !== undefined && rememberToken !== undefined && equals(rememberToken, token) ? user : undefined
  }

  async updateRememberToken(user: Authenticatable, token: string): Promise<void> {
    user.setRememberToken(token)
    // Like Laravel, don't touch updated_at just for the remember token.
    const model = user as Authenticatable & Partial<ModelInstance> & { timestamps?: boolean }
    const timestamps = model.timestamps
    if (timestamps !== undefined) model.timestamps = false
    try {
      await model.save?.()
    } finally {
      if (timestamps !== undefined) model.timestamps = timestamps
    }
  }

  async retrieveByCredentials(credentials: Credentials): Promise<Authenticatable | undefined> {
    const conditions = Object.entries(credentials).filter(([key]) => !key.includes('password'))
    if (conditions.length === 0) return undefined
    let query = this.model.query()
    for (const [key, value] of conditions) {
      if (Array.isArray(value)) query = query.whereIn(key, value)
      else if (typeof value === 'function') (value as (q: typeof query) => void)(query)
      else query = query.where(key, value)
    }
    return ((await query.first()) ?? undefined) as Authenticatable | undefined
  }

  async validateCredentials(user: Authenticatable, credentials: Credentials): Promise<boolean> {
    const plain = credentials.password
    if (typeof plain !== 'string') return false
    return this.hasher.check(plain, user.getAuthPassword())
  }

  /** Rehash the stored password when the hasher's settings changed (Laravel 11's rehash_on_login). */
  async rehashPasswordIfRequired(user: Authenticatable, credentials: Credentials, force = false): Promise<void> {
    const plain = credentials.password
    if (typeof plain !== 'string') return
    if (!force && !this.hasher.needsRehash(user.getAuthPassword())) return
    const model = user as Authenticatable & Partial<ModelInstance> & { getAuthPasswordName?(): string }
    model.setAttribute?.(model.getAuthPasswordName?.() ?? 'password', await this.hasher.make(plain))
    await model.save?.()
  }

  getModel(): AuthModel {
    return this.model
  }
}
