import {
  ConfigRepository,
  Hasher,
  HttpRequest,
  type AuthFactory,
  type Authenticatable,
  type Container,
  type Credentials,
  type Guard,
  type StatefulGuard,
  type UserProvider,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { EloquentUserProvider, type AuthModel } from './EloquentUserProvider'
import { SessionGuard } from './guards/SessionGuard'
import { TokenGuard } from './guards/TokenGuard'
import { TokenRepository } from './tokens/PersonalAccessTokens'

export type GuardFactory = (name: string, config: Record<string, unknown>) => Guard
export type UserProviderFactory = (config: Record<string, unknown>) => UserProvider

interface ScopeState {
  guards: Map<string, Guard>
  defaultGuard: string | undefined
  resolverInstalled: boolean
}

/**
 * Laravel's AuthManager. A root singleton, but every container scope (request, job) gets its own guards and its
 * own shouldUse() default, so users never leak between concurrent requests. Guard methods called on the manager
 * (Auth.user(), Auth.attempt(), …) go to the default guard.
 */
export class AuthManager implements AuthFactory {
  readonly #customGuards = new Map<string, GuardFactory>()
  readonly #customProviders = new Map<string, UserProviderFactory>()
  readonly #scopes = new WeakMap<Container, ScopeState>()

  constructor(private readonly app: Container) {}

  guard(name?: string): StatefulGuard | Guard {
    return this.guardIn(this.#container(), name)
  }

  /** The guard for an explicit container (scope). */
  guardIn(container: Container, name?: string): StatefulGuard | Guard {
    const state = this.#state(container)
    const guardName = name ?? state.defaultGuard ?? this.getDefaultDriver()
    let guard = state.guards.get(guardName)
    if (guard === undefined) {
      guard = this.#resolve(guardName, container)
      state.guards.set(guardName, guard)
      this.#installUserResolver(container, state)
    }
    return guard
  }

  /** Make `name` the default guard for the rest of this request (the `auth:name` middleware calls it). */
  shouldUse(name: string): void {
    this.#state(this.#container()).defaultGuard = name
  }

  /** config('auth.defaults.guard'), default 'web'. */
  getDefaultDriver(): string {
    return this.#config().get<string>('auth.defaults.guard', 'web')
  }

  extend(driver: string, factory: GuardFactory): void {
    this.#customGuards.set(driver, factory)
  }

  provider(driver: string, factory: UserProviderFactory): void {
    this.#customProviders.set(driver, factory)
  }

  /** The user provider named in config('auth.providers') (default: auth.defaults.provider ?? 'users'). */
  createUserProvider(name?: string): UserProvider {
    return this.#createUserProvider(name, true)
  }

  /**
   * @internal A model saved in the current scope (a request, a job): each session guard already resolved there takes it
   * when it is its signed-in user with a new password, so `auth.session` keeps the hash the request saved. Resolves no
   * guard of its own.
   */
  userSaved(model: unknown): void {
    for (const guard of this.#scopes.get(this.#container())?.guards.values() ?? []) {
      if (guard instanceof SessionGuard) guard.takeSavedUser(model)
    }
  }

  /** Forget the resolved guards of the current scope (tests). */
  forgetGuards(): void {
    this.#scopes.delete(this.#container())
  }

  // Guard methods, forwarded to the default guard (Laravel's AuthManager::__call).

  user<T extends Authenticatable = Authenticatable>(): Promise<T | undefined> {
    return this.guard().user<T>()
  }

  check(): Promise<boolean> {
    return this.guard().check()
  }

  guest(): Promise<boolean> {
    return this.guard().guest()
  }

  id(): Promise<unknown> {
    return this.guard().id()
  }

  validate(credentials: Credentials): Promise<boolean> {
    return this.guard().validate(credentials)
  }

  hasUser(): boolean {
    return this.guard().hasUser()
  }

  setUser(user: Authenticatable): void {
    this.guard().setUser(user)
  }

  async attempt(credentials: Credentials, remember = false): Promise<boolean> {
    return this.#stateful().attempt(credentials, remember)
  }

  async once(credentials: Credentials): Promise<boolean> {
    return this.#stateful().once(credentials)
  }

  async login(user: Authenticatable, remember = false): Promise<void> {
    return this.#stateful().login(user, remember)
  }

  async loginUsingId(id: unknown, remember = false): Promise<Authenticatable | false> {
    return this.#stateful().loginUsingId(id, remember)
  }

  async logout(): Promise<void> {
    return this.#stateful().logout()
  }

  /** Logs the default guard out on this device only (the remember token isn't cycled). */
  async logoutCurrentDevice(): Promise<void> {
    return this.#deviceGuard().logoutCurrentDevice()
  }

  /** Ends the user's other sessions, on their next request through `auth.session`. This one stays signed in. */
  async logoutOtherDevices(password: string): Promise<Authenticatable | undefined> {
    return this.#deviceGuard().logoutOtherDevices(password)
  }

  viaRemember(): boolean {
    const guard = this.guard() as Guard & { viaRemember?(): boolean }
    return guard.viaRemember?.() ?? false
  }

  #resolve(name: string, container: Container): Guard {
    const config = this.#config().get<Record<string, unknown> | undefined>(`auth.guards.${name}`)
    if (config === undefined) throw new Error(`Auth guard [${name}] is not defined.`)
    const driver = String(config.driver)
    const custom = this.#customGuards.get(driver)
    if (custom !== undefined) return custom(name, config)
    const provider = this.#createUserProvider(config.provider as string | undefined, false)
    if (driver === 'session') {
      return new SessionGuard(name, provider, container, {
        rememberDuration: (config.remember as number | undefined) ?? 576000,
        rehashOnLogin: this.#config().get<boolean>('hashing.rehash_on_login', true),
      })
    }
    if (driver === 'token') {
      return new TokenGuard(name, provider, container, this.app.make(TokenRepository), {
        expiration: this.#resolveExpiration(name, config.expiration),
      })
    }
    throw new Error(`Auth driver [${driver}] for guard [${name}] is not defined.`)
  }

  /**
   * Without a model, a guard's provider (`strict` false) throws on its first lookup instead, as Laravel's does: a
   * guest's request never asks it, so `await request().user()` is undefined in an app that sets up no users.
   */
  #createUserProvider(name: string | undefined, strict: boolean): UserProvider {
    const providerName = name ?? this.#config().get<string>('auth.defaults.provider', 'users')
    const config = this.#config().get<Record<string, unknown> | undefined>(`auth.providers.${providerName}`)
    if (config === undefined) throw new Error(`Authentication user provider [${providerName}] is not defined.`)
    const driver = String(config.driver ?? 'eloquent')
    const custom = this.#customProviders.get(driver)
    if (custom !== undefined) return custom(config)
    if (driver !== 'eloquent') throw new Error(`Authentication user provider [${driver}] is not defined.`)
    if (config.model === undefined || config.model === null) {
      const error = new Error(`Authentication user provider [${providerName}] has no model: set auth.providers.${providerName}.model.`)
      if (strict) throw error
      const fail = (): Promise<never> => Promise.reject(error)
      return { retrieveById: fail, retrieveByToken: fail, updateRememberToken: fail, retrieveByCredentials: fail, validateCredentials: fail }
    }
    return new EloquentUserProvider(this.app.make(Hasher), config.model as AuthModel)
  }

  /**
   * Accepts a number or a numeric string (env() returns strings), so the rolling expiry is not silently disabled by
   * an ordinary config value. null/undefined means no rolling expiry; anything else that isn't finite is rejected.
   */
  #resolveExpiration(guard: string, expiration: unknown): number | null {
    if (expiration === null || expiration === undefined) return null
    const coerced = Number(expiration)
    if (!Number.isFinite(coerced)) {
      throw new Error(`Auth guard [${guard}]: [expiration] must be a number, got ${JSON.stringify(expiration)}.`)
    }
    return coerced
  }

  /** request.user(guard) asks the guards of the request's scope (Laravel's user resolver). */
  #installUserResolver(container: Container, state: ScopeState): void {
    if (state.resolverInstalled || !container.bound(HttpRequest)) return
    state.resolverInstalled = true
    container.make(HttpRequest).setUserResolver((guard?: string) => this.guardIn(container, guard).user())
  }

  #deviceGuard(): SessionGuard {
    const guard = this.guard() as Guard & Partial<SessionGuard>
    if (typeof guard.logoutOtherDevices !== 'function') {
      throw new Error(`The [${guard.name ?? this.#state(this.#container()).defaultGuard ?? this.getDefaultDriver()}] guard can't log out other devices.`)
    }
    return guard as SessionGuard
  }

  #stateful(): StatefulGuard {
    const guard = this.guard()
    if (typeof (guard as Partial<StatefulGuard>).attempt !== 'function') {
      throw new Error('The default guard does not support attempt(), login() or logout() (it is not a stateful guard).')
    }
    return guard as StatefulGuard
  }

  #state(container: Container): ScopeState {
    let state = this.#scopes.get(container)
    if (state === undefined) {
      state = { guards: new Map(), defaultGuard: undefined, resolverInstalled: false }
      this.#scopes.set(container, state)
    }
    return state
  }

  #container(): Container {
    return currentContainer() ?? this.app
  }

  #config(): ConfigRepository {
    return this.app.make(ConfigRepository)
  }
}
