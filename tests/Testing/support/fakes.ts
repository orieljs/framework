import { HttpRequest, Session, type AuthFactory, type Authenticatable, type Container, type Guard, type StatefulGuard, type UserProvider } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Arr } from '@orieljs/support'

/** A Session contract fake with Laravel's flash rules (errors and _old_input are flashed). */
export class MemorySession implements Session {
  attributes: Record<string, unknown> = {}
  started = false
  getId(): string { return 'memory' }
  async start(): Promise<void> {
    this.started = true
    if (!this.has('_token')) this.regenerateToken()
  }
  async save(): Promise<void> {
    this.forget(...this.get<string[]>('_flash.old', []))
    this.put('_flash', { old: this.get<string[]>('_flash.new', []), new: [] })
  }
  all(): Record<string, unknown> { return this.attributes }
  has(key: string): boolean { return Arr.get(this.attributes, key) !== undefined }
  only(keys: string[]): Record<string, unknown> { return Arr.only(this.attributes, keys) }
  except(keys: string[]): Record<string, unknown> { return Arr.except(this.attributes, keys) }
  exists(...keys: string[]): boolean { return keys.every((key) => Arr.has(this.attributes, key)) }
  missing(...keys: string[]): boolean { return !this.exists(...keys) }
  increment(key: string, amount = 1): number {
    const value = Number(this.get(key, 0)) + amount
    this.put(key, value)
    return value
  }
  decrement(key: string, amount = 1): number { return this.increment(key, -amount) }
  remove<T = unknown>(key: string): T { return this.pull<T>(key) }
  get<T = unknown>(key: string, defaultValue?: T): T { return Arr.get(this.attributes, key, defaultValue) }
  put(key: string | Record<string, unknown>, value?: unknown): void {
    for (const [k, v] of typeof key === 'string' ? [[key, value] as const] : Object.entries(key)) Arr.set(this.attributes, k, v)
  }
  push(key: string, value: unknown): void { this.put(key, [...this.get<unknown[]>(key, []), value]) }
  pull<T = unknown>(key: string, defaultValue?: T): T {
    const value = this.get(key, defaultValue)
    this.forget(key)
    return value
  }
  forget(...keys: string[]): void { for (const key of keys) Arr.forget(this.attributes, key) }
  flush(): void { this.attributes = {} }
  flash(key: string, value: unknown = true): void {
    this.put(key, value)
    this.push('_flash.new', key)
  }
  now(key: string, value: unknown): void { this.put(key, value) }
  reflash(): void {}
  keep(): void {}
  getOldInput<T = unknown>(key?: string, defaultValue?: T): T { return Arr.get(this.get('_old_input', {}), key, defaultValue) }
  flashInput(input: Record<string, unknown>): void { this.flash('_old_input', input) }
  token(): string { return this.get('_token', '') }
  regenerateToken(): void { this.put('_token', 'token-1') }
  async regenerate(): Promise<void> {}
  async invalidate(): Promise<void> { this.flush() }
  previousUrl(): string | undefined { return this.get<string | undefined>('_previous.url') }
  setPreviousUrl(url: string): void { this.put('_previous.url', url) }
}

export class FakeUser implements Authenticatable {
  constructor(readonly id: number, readonly name = `user${id}`) {}
  getAuthIdentifierName(): string { return 'id' }
  getAuthIdentifier(): unknown { return this.id }
  getAuthPassword(): string { return '' }
  getRememberToken(): string | undefined { return undefined }
  setRememberToken(): void {}
  getRememberTokenName(): string { return 'remember_token' }
}

/** A session-style guard: an explicit user, else the id stored under login_<guard> in the scope's session. */
class FakeGuard implements StatefulGuard {
  #user: Authenticatable | undefined
  constructor(private readonly name: string, private readonly scope: Container, private readonly users: Map<unknown, Authenticatable>) {}
  private session(): Session { return this.scope.make(Session) }
  async check(): Promise<boolean> { return (await this.user()) !== undefined }
  async guest(): Promise<boolean> { return !(await this.check()) }
  async user<T extends Authenticatable = Authenticatable>(): Promise<T | undefined> {
    return (this.#user ?? this.users.get(this.session().get(`login_${this.name}`))) as T | undefined
  }
  current(): Authenticatable | undefined { return this.#user ?? this.users.get(this.session().get(`login_${this.name}`)) }
  async id(): Promise<unknown> { return (await this.user())?.getAuthIdentifier() }
  async validate(): Promise<boolean> { return false }
  hasUser(): boolean { return this.#user !== undefined }
  setUser(user: Authenticatable): void { this.#user = user }
  async attempt(): Promise<boolean> { return false }
  async once(): Promise<boolean> { return false }
  async login(user: Authenticatable): Promise<void> {
    this.session().put(`login_${this.name}`, user.getAuthIdentifier())
    this.#user = user
  }
  async loginUsingId(): Promise<false> { return false }
  async logout(): Promise<void> {
    this.session().forget(`login_${this.name}`)
    this.#user = undefined
  }
}

/** Mirrors Auth's AuthManager: a root singleton keeping one set of guards per scope, installing request.user()'s resolver on creation. */
interface ScopeState {
  guards: Map<string, FakeGuard>
  defaultGuard?: string
}

export class FakeAuth implements AuthFactory {
  readonly scopes = new WeakMap<object, ScopeState>()
  constructor(readonly users: Map<unknown, Authenticatable>) {}
  guard(name?: string): StatefulGuard | Guard {
    const scope = currentContainer()!
    let state = this.scopes.get(scope)
    if (state === undefined) this.scopes.set(scope, (state = { guards: new Map() }))
    const guardName = name ?? state.defaultGuard ?? 'web'
    let guard = state.guards.get(guardName)
    if (guard === undefined) {
      const created = new FakeGuard(guardName, scope, this.users)
      state.guards.set(guardName, (guard = created))
      if (scope.bound(HttpRequest)) scope.make(HttpRequest).setUserResolver((name?: string) => scope.run(() => this.guard(name).user()))
    }
    return guard
  }
  shouldUse(name: string): void {
    const scope = currentContainer()!
    const state: ScopeState = this.scopes.get(scope) ?? { guards: new Map() }
    state.defaultGuard = name
    this.scopes.set(scope, state)
  }
  extend(): void {}
  provider(_driver: string, _factory: (config: Record<string, unknown>) => UserProvider): void {}
}
