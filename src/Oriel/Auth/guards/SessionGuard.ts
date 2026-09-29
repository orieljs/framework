import { createHash } from 'node:crypto'
import {
  CookieJar,
  EventDispatcher,
  HttpRequest,
  Session,
  type Authenticatable,
  type Container,
  type Credentials,
  type StatefulGuard,
  type Token,
  type UserProvider,
} from '@orieljs/contracts'
import { BindingResolutionError } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { Attempting, Failed, Login, Logout, Validated } from '../events'

export interface SessionGuardOptions {
  /** Minutes the remember-me cookie lasts (default 576000, five years). */
  rememberDuration?: number
  /** Rehash the password after a successful attempt when the hasher's settings changed (hashing.rehash_on_login). */
  rehashOnLogin?: boolean
}

const GUARD_HASH = createHash('sha1').update('Oriel\\Auth\\SessionGuard').digest('hex')

/**
 * Laravel's SessionGuard: the user id lives in the session under `login_<guard>_<sha1>`; "remember me" is a
 * `remember_<guard>_<sha1>` cookie holding `id|token|passwordHash`. One instance per request scope.
 */
export class SessionGuard implements StatefulGuard {
  #user: Authenticatable | undefined
  #lastAttempted: Authenticatable | undefined
  #loggedOut = false
  #viaRemember = false
  #recallAttempted = false

  constructor(
    readonly name: string,
    readonly provider: UserProvider,
    private readonly container: Container,
    private readonly options: SessionGuardOptions = {},
  ) {}

  async user<T extends Authenticatable = Authenticatable>(): Promise<T | undefined> {
    if (this.#loggedOut) return undefined
    if (this.#user !== undefined) return this.#user as T

    const id = this.#session()?.get<unknown>(this.getName())
    if (id !== undefined && id !== null) this.#user = await this.provider.retrieveById(id)

    if (this.#user === undefined) {
      const recaller = this.#request()?.cookie(this.getRecallerName())
      if (recaller !== undefined) {
        const user = await this.#userFromRecaller(recaller)
        if (user !== undefined) {
          this.#user = user
          await this.#updateSession(user.getAuthIdentifier())
          await this.#dispatch(new Login(this.name, user, true))
        }
      }
    }
    return this.#user as T | undefined
  }

  /** The user already resolved in this request, without touching the provider (used by request.user()). */
  currentUser(): Authenticatable | undefined {
    return this.#loggedOut ? undefined : this.#user
  }

  async id(): Promise<unknown> {
    if (this.#loggedOut) return undefined
    return this.#user?.getAuthIdentifier() ?? this.#session()?.get<unknown>(this.getName()) ?? undefined
  }

  async check(): Promise<boolean> {
    return (await this.user()) !== undefined
  }

  async guest(): Promise<boolean> {
    return !(await this.check())
  }

  async validate(credentials: Credentials): Promise<boolean> {
    this.#lastAttempted = await this.provider.retrieveByCredentials(credentials)
    return this.#hasValidCredentials(this.#lastAttempted, credentials)
  }

  async attempt(credentials: Credentials, remember = false): Promise<boolean> {
    await this.#dispatch(new Attempting(this.name, credentials, remember))
    const user = await this.provider.retrieveByCredentials(credentials)
    this.#lastAttempted = user
    if (user !== undefined && (await this.#hasValidCredentials(user, credentials))) {
      if (this.options.rehashOnLogin !== false) {
        await (this.provider as { rehashPasswordIfRequired?(u: Authenticatable, c: Credentials): Promise<void> }).rehashPasswordIfRequired?.(
          user,
          credentials,
        )
      }
      await this.login(user, remember)
      return true
    }
    await this.#dispatch(new Failed(this.name, user, credentials))
    return false
  }

  /** Log in for this request only (no session, no cookie). */
  async once(credentials: Credentials): Promise<boolean> {
    await this.#dispatch(new Attempting(this.name, credentials, false))
    if (await this.validate(credentials)) {
      this.setUser(this.#lastAttempted!)
      return true
    }
    return false
  }

  async login(user: Authenticatable, remember = false): Promise<void> {
    await this.#updateSession(user.getAuthIdentifier())
    if (remember) {
      if (user.getRememberToken() === undefined) await this.#cycleRememberToken(user)
      this.#queueRecallerCookie(user)
    }
    await this.#dispatch(new Login(this.name, user, remember))
    this.setUser(user)
  }

  async loginUsingId(id: unknown, remember = false): Promise<Authenticatable | false> {
    const user = await this.provider.retrieveById(id)
    if (user === undefined) return false
    await this.login(user, remember)
    return user
  }

  /** Forgets the user, the session key and the remember cookie, and cycles the remember token. */
  async logout(): Promise<void> {
    const user = await this.user()
    this.#session()?.forget(this.getName())
    const jar = this.#jar()
    if (jar !== undefined && this.#request()?.cookie(this.getRecallerName()) !== undefined) {
      jar.queue(jar.forget(this.getRecallerName()))
    }
    if (user !== undefined && user.getRememberToken() !== undefined) await this.#cycleRememberToken(user)
    await this.#dispatch(new Logout(this.name, user))
    this.#user = undefined
    this.#loggedOut = true
  }

  hasUser(): boolean {
    return this.#user !== undefined
  }

  setUser(user: Authenticatable): void {
    this.#user = user
    this.#loggedOut = false
  }

  /** Whether the user was authenticated by the remember-me cookie. */
  viaRemember(): boolean {
    return this.#viaRemember
  }

  getLastAttempted(): Authenticatable | undefined {
    return this.#lastAttempted
  }

  /** The session key holding the user id. */
  getName(): string {
    return `login_${this.name}_${GUARD_HASH}`
  }

  /** The remember-me cookie name. */
  getRecallerName(): string {
    return `remember_${this.name}_${GUARD_HASH}`
  }

  async #hasValidCredentials(user: Authenticatable | undefined, credentials: Credentials): Promise<boolean> {
    const valid = user !== undefined && (await this.provider.validateCredentials(user, credentials))
    if (valid) await this.#dispatch(new Validated(this.name, user))
    return valid
  }

  async #userFromRecaller(recaller: string): Promise<Authenticatable | undefined> {
    const segments = recaller.split('|')
    if (this.#recallAttempted || segments.length !== 3 || segments[0] === '' || segments[1] === '') return undefined
    this.#recallAttempted = true
    const user = await this.provider.retrieveByToken(segments[0], segments[1]!)
    this.#viaRemember = user !== undefined
    return user
  }

  /** Stores the id and gives the session a new id (fixation), keeping its data and CSRF token. */
  async #updateSession(id: unknown): Promise<void> {
    const session = this.#session()
    if (session === undefined) return
    session.put(this.getName(), id)
    const store = session as Session & { migrate?(destroy?: boolean): Promise<void> }
    if (typeof store.migrate === 'function') await store.migrate(true)
    else await session.regenerate(true)
  }

  async #cycleRememberToken(user: Authenticatable): Promise<void> {
    await this.provider.updateRememberToken(user, Str.random(60))
  }

  #queueRecallerCookie(user: Authenticatable): void {
    const jar = this.#jar()
    if (jar === undefined) return
    const value = `${String(user.getAuthIdentifier())}|${user.getRememberToken() ?? ''}|${user.getAuthPassword()}`
    jar.queue(jar.make(this.getRecallerName(), value, this.options.rememberDuration ?? 576000))
  }

  #session(): Session | undefined {
    return this.#optional(Session)
  }

  #request(): HttpRequest | undefined {
    return this.container.bound(HttpRequest) ? this.container.make(HttpRequest) : undefined
  }

  #jar(): CookieJar | undefined {
    return this.#optional(CookieJar)
  }

  /** A scoped service, or undefined when it isn't bound or we're on the root container (CLI). */
  #optional<T>(token: Token<T>): T | undefined {
    if (!this.container.bound(token)) return undefined
    try {
      return this.container.make(token)
    } catch (error) {
      if (error instanceof BindingResolutionError) return undefined
      throw error
    }
  }

  async #dispatch(event: object): Promise<void> {
    if (this.container.bound(EventDispatcher)) await this.container.make(EventDispatcher).dispatch(event)
  }
}
