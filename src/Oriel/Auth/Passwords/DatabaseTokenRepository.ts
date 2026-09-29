import { createHmac } from 'node:crypto'
import type { DatabaseConnection, Hasher, Row } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { parseStoredDate } from '../dates'

/** What the token repository needs from a user (CanResetPassword). */
export interface CanResetPasswordUser {
  getEmailForPasswordReset(): string
}

/**
 * Laravel's DatabaseTokenRepository: one row per email in `password_reset_tokens`, the token stored hashed with
 * the Hasher. `expires` and `throttle` are in seconds.
 */
export class DatabaseTokenRepository {
  constructor(
    private readonly connection: () => DatabaseConnection,
    private readonly hasher: Hasher,
    private readonly table: string,
    private readonly hashKey: Uint8Array | string,
    private readonly expires = 3600,
    private readonly throttle = 60,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Replaces the user's token with a new one and returns it in plain text. */
  async create(user: CanResetPasswordUser): Promise<string> {
    const email = user.getEmailForPasswordReset()
    await this.#query().where('email', email).delete()
    const token = createHmac('sha256', this.hashKey).update(Str.random(40)).digest('hex')
    await this.#query().insert({ email, token: await this.hasher.make(token), created_at: this.clock() })
    return token
  }

  /** Whether the token matches the user's unexpired record. */
  async exists(user: CanResetPasswordUser, token: string): Promise<boolean> {
    const record = await this.#record(user)
    if (record === undefined || typeof record.token !== 'string' || this.#expired(record.created_at)) return false
    return this.hasher.check(token, record.token)
  }

  /** Whether a token was created less than `throttle` seconds ago. */
  async recentlyCreatedToken(user: CanResetPasswordUser): Promise<boolean> {
    if (this.throttle <= 0) return false
    const createdAt = parseStoredDate((await this.#record(user))?.created_at)
    return createdAt !== undefined && createdAt.getTime() + this.throttle * 1000 > this.clock().getTime()
  }

  async delete(user: CanResetPasswordUser): Promise<void> {
    await this.#query().where('email', user.getEmailForPasswordReset()).delete()
  }

  async deleteExpired(): Promise<void> {
    await this.#query().where('created_at', '<', new Date(this.clock().getTime() - this.expires * 1000)).delete()
  }

  #record(user: CanResetPasswordUser): Promise<Row | undefined> {
    return this.#query().where('email', user.getEmailForPasswordReset()).first()
  }

  /** A created_at that can't be read counts as expired (fail closed). */
  #expired(createdAt: unknown): boolean {
    const created = parseStoredDate(createdAt)
    return created === undefined || created.getTime() + this.expires * 1000 < this.clock().getTime()
  }

  #query() {
    return this.connection().table<Row>(this.table)
  }
}
