import { createHash } from 'node:crypto'
import {
  CookieJar,
  Encrypter,
  EventDispatcher,
  Hasher,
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
import { equals } from '../equals'
import { InvalidPasswordError } from '../errors'
import { Attempting, CurrentDeviceLogout, Failed, Login, Logout, OtherDeviceLogout, Validated } from '../events'
import { matchesSessionPasswordHash, passwordHashKey, sessionPasswordHash } from '../passwordHash'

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
      await this.rehashIfRequired(user, credentials)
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
    this.#forget()
    if (user !== undefined && user.getRememberToken() !== undefined) await this.#cycleRememberToken(user)
    await this.#dispatch(new Logout(this.name, user))
    this.#signedOut()
  }

  /** Logs out here only: the remember token isn't cycled, so the user's other remembered devices keep working. */
  async logoutCurrentDevice(): Promise<void> {
    const user = await this.user()
    this.#forget()
    await this.#dispatch(new CurrentDeviceLogout(this.name, user))
    this.#signedOut()
  }

  /**
   * Ends the user's other sessions, on their next request through `auth.session`, by rehashing the password they gave.
   * This session stays signed in, and so does this device's remember cookie. Undefined for a guest.
   */
  async logoutOtherDevices(password: string): Promise<Authenticatable | undefined> {
    const user = await this.user()
    if (user === undefined) return undefined
    if (!(await this.container.make(Hasher).check(password, user.getAuthPassword()))) throw new InvalidPasswordError()
    const provider = this.provider as { rehashPasswordIfRequired?(u: Authenticatable, c: Credentials, force?: boolean): Promise<void> }
    if (provider.rehashPasswordIfRequired === undefined) throw new Error(`The [${this.name}] guard's user provider can't rehash a password.`)
    await provider.rehashPasswordIfRequired(user, { password }, true)
    this.keepPasswordHash()
    const recaller = this.getRecallerName()
    const mine = (value: string | undefined) => value?.split('|')[0] === String(user.getAuthIdentifier())
    const remembered = mine(this.#request()?.cookie(recaller)) || this.#jar()?.queued().some((cookie) => cookie.name === recaller && mine(cookie.value)) === true
    if (remembered) this.#queueRecallerCookie(user)
    await this.#dispatch(new OtherDeviceLogout(this.name, user))
    return user
  }

  /** @internal Whether this request has a session: a cached page's route leaves StartSession out. */
  hasStartedSession(): boolean {
    const session = this.#session() as (Session & { isStarted?(): boolean }) | undefined
    return session !== undefined && (session.isStarted?.() ?? true)
  }

  /**
   * @internal For `auth.session`: whether the signed-in user's password is the one this session and this device's remember
   * cookie were made with. A session with no stored hash stores one and carries on.
   */
  passwordHashMatches(): boolean {
    const user = this.#user
    if (user === undefined) return true
    if (this.#viaRemember) {
      const remembered = this.#request()?.cookie(this.getRecallerName())?.split('|')[2]
      if (remembered === undefined || !equals(user.getAuthPassword(), remembered)) return false
    }
    const stored = this.#session()?.get<string>(passwordHashKey(this.name))
    if (stored === undefined) {
      this.keepPasswordHash()
      return true
    }
    return matchesSessionPasswordHash(user.getAuthPassword(), stored, this.#encryptionKeys())
  }

  /**
   * @internal After a request: this session keeps the current password's hash, which covers a login and a new password,
   * and `before` (the password the request began with) tells when this device's remember cookie needs the new one too.
   */
  keepPasswordHash(before?: string): void {
    const user = this.#user
    if (user === undefined) return
    const hash = user.getAuthPassword()
    if (hash === '') return
    this.#session()?.put(passwordHashKey(this.name), sessionPasswordHash(hash, this.#encryptionKeys()[0]!))
    // Only this user's own remember cookie: signing in as someone else mid-request mustn't hand the browser theirs.
    const recaller = this.#request()?.cookie(this.getRecallerName())
    if (before !== undefined && before !== hash && recaller?.split('|')[0] === String(user.getAuthIdentifier())) {
      this.#queueRecallerCookie(user)
    }
  }

  /**
   * @internal After the password checked out: rehash it when the hasher's settings changed (hashing.rehash_on_login).
   * attempt() and the two-factor sign-in both call it.
   */
  async rehashIfRequired(user: Authenticatable, credentials: Credentials): Promise<void> {
    if (this.options.rehashOnLogin === false) return
    await (this.provider as { rehashPasswordIfRequired?(u: Authenticatable, c: Credentials): Promise<void> }).rehashPasswordIfRequired?.(user, credentials)
  }

  /**
   * @internal A saved model that is this guard's user (same class and key) with a different password becomes the user,
   * so a password saved on a freshly loaded instance, not on request().user(), is the one this session keeps.
   */
  takeSavedUser(model: unknown): void {
    const user = this.#user
    if (user === undefined || model === user || typeof model !== 'object' || model === null) return
    if (model.constructor !== user.constructor) return
    const saved = model as Authenticatable & { getAuthPasswordName?(): string; wasChanged?(...keys: string[]): boolean }
    if (String(saved.getAuthIdentifier()) !== String(user.getAuthIdentifier())) return
    // Only a save that wrote a new password: a partly loaded instance saved for another column must not stand in.
    if (saved.wasChanged?.(saved.getAuthPasswordName?.() ?? 'password') !== true) return
    const hash = saved.getAuthPassword()
    if (hash !== '' && hash !== user.getAuthPassword()) this.#user = saved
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

  /** Forgets the session key and, when this request had one, the remember cookie. */
  #forget(): void {
    this.#session()?.forget(this.getName())
    const jar = this.#jar()
    if (jar !== undefined && this.#request()?.cookie(this.getRecallerName()) !== undefined) {
      jar.queue(jar.forget(this.getRecallerName()))
    }
  }

  #signedOut(): void {
    this.#user = undefined
    this.#loggedOut = true
  }

  /** The app's keys, the current one first. */
  #encryptionKeys(): Uint8Array[] {
    const encrypter = this.container.make(Encrypter) as Encrypter & { getAllKeys?(): Uint8Array[] }
    return encrypter.getAllKeys?.() ?? [encrypter.getKey()]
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
