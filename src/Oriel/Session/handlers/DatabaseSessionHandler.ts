import { AuthFactory, ExceptionHandler, HttpRequest, type Container, type DatabaseConnection, type Guard, type Row, type SessionHandler } from '@orieljs/contracts'

/**
 * Laravel's DatabaseSessionHandler over the DatabaseManager contract: table `sessions` with `id`, `user_id`,
 * `ip_address`, `user_agent`, `payload` (base64) and `last_activity` (unix seconds). One instance per Store,
 * because `exists` is per-request state. Unlike Laravel's, it keeps the visitor's address and browser only when asked:
 * Live on a cached page gives anonymous readers a session too.
 */
export class DatabaseSessionHandler implements SessionHandler {
  #exists = false

  constructor(
    private readonly connection: () => DatabaseConnection,
    private readonly table: string,
    private readonly minutes: number,
    /** The current container, for the request (ip, user agent) and the logged-in user. */
    private readonly container: () => Container | undefined = () => undefined,
    private readonly clock: () => number = Date.now,
    private readonly options: { clientDetails?: boolean } = {},
  ) {}

  async read(id: string): Promise<string> {
    const session = await this.#query().where('id', id).first()
    if (session === undefined) return ''
    this.#exists = true
    if (Number(session.last_activity) < this.#now() - this.minutes * 60) return ''
    return typeof session.payload === 'string' ? Buffer.from(session.payload, 'base64').toString('utf8') : ''
  }

  async write(id: string, data: string): Promise<void> {
    const payload = await this.#payload(data)
    if (this.#exists) {
      await this.#query().where('id', id).update(payload)
      return
    }
    try {
      await this.#query().insert({ id, ...payload })
    } catch {
      await this.#query().where('id', id).update(payload)
    }
    this.#exists = true
  }

  async destroy(id: string): Promise<void> {
    await this.#query().where('id', id).delete()
  }

  async gc(maxLifetimeSeconds: number): Promise<void> {
    await this.#query().where('last_activity', '<=', this.#now() - maxLifetimeSeconds).delete()
  }

  /** Called by Store.migrate(): the next write inserts a new row. */
  setExists(exists: boolean): void {
    this.#exists = exists
  }

  #query() {
    return this.connection().table<Row>(this.table)
  }

  #now(): number {
    return Math.floor(this.clock() / 1000)
  }

  async #payload(data: string): Promise<Row> {
    const payload: Row = { payload: Buffer.from(data, 'utf8').toString('base64'), last_activity: this.#now() }
    const container = this.container()
    if (container === undefined) return payload
    if (this.options.clientDetails !== true) {
      // Written as null, so turning the setting off clears what a session stored before.
      payload.ip_address = null
      payload.user_agent = null
    } else if (container.bound(HttpRequest)) {
      const request = container.make(HttpRequest)
      payload.ip_address = request.ip() ?? null
      payload.user_agent = (request.header('user-agent') ?? '').slice(0, 500)
    }
    if (container.bound(AuthFactory)) {
      // Only when the guard already holds a user, so writing a session never triggers a user query.
      const guard = await this.#guard(container)
      payload.user_id = guard?.hasUser() ? ((await guard.id()) ?? null) : null
    }
    return payload
  }

  /** The default guard, or undefined when it can't be built (the error is reported, not thrown). */
  async #guard(container: Container): Promise<Guard | undefined> {
    try {
      return container.make(AuthFactory).guard()
    } catch (error) {
      // A guard that can't be built must not take every web request down with it.
      try {
        if (container.bound(ExceptionHandler)) await container.make(ExceptionHandler).report(error)
      } catch {
        // A failing reporter must not bring the request down either.
      }
      return undefined
    }
  }
}
