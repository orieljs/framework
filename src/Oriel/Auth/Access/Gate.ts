import {
  AuthFactory,
  ClassRegistry,
  type AbilityCallback,
  type Authenticatable,
  type Class,
  type Gate as GateContract,
} from '@orieljs/contracts'
import { BindingResolutionError, currentContainer } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { GateResponse } from './Response'

const GUESTS = Symbol.for('oriel:auth.allowGuests')

/** Let an ability callback run for guests (its user argument may be undefined). */
export function allowGuests<T extends AbilityCallback>(callback: T): T {
  Object.defineProperty(callback, GUESTS, { value: true })
  return callback
}

type Result = boolean | GateResponse | undefined | null | void
type AbilityResult = Result | Promise<Result>
export type GateAbility =
  | ((user: Authenticatable | undefined, ...args: unknown[]) => AbilityResult)
  | readonly [PolicyClass, string]
export type BeforeCallback = (user: Authenticatable | undefined, ability: string, ...args: unknown[]) => AbilityResult
export type AfterCallback = (user: Authenticatable | undefined, ability: string, result: boolean | GateResponse | undefined, ...args: unknown[]) => AbilityResult
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PolicyClass = (new () => any) & { allowGuests?: boolean | string[] }

interface GateState {
  abilities: Map<string, GateAbility>
  policies: Map<Class<unknown>, PolicyClass>
  discovered: Map<string, PolicyClass>
  before: BeforeCallback[]
  after: AfterCallback[]
}

/** The user of the current scope's default guard; guests (and the CLI root container) resolve to undefined. */
async function defaultUser(): Promise<Authenticatable | undefined> {
  const container = currentContainer()
  if (container === undefined || !container.bound(AuthFactory)) return undefined
  try {
    return await container.make(AuthFactory).guard().user()
  } catch (error) {
    if (error instanceof BindingResolutionError) return undefined
    throw error
  }
}

const normalize = (result: Result): boolean | GateResponse | undefined =>
  result === null || result === undefined ? undefined : result instanceof GateResponse ? result : result === true

/** The last segment of a class-like name: 'App\\Models\\Post', 'App.Models.Post' and 'Post' all give 'Post'. */
const baseName = (name: string): string => name.split(/[\\/.]/).at(-1) ?? name

/**
 * Laravel's Gate (Illuminate\Auth\Access\Gate; the `Gate` export of this package is the facade): abilities, policies (explicit or discovered), before/after callbacks. Ability callbacks and policy
 * methods are not called for guests unless they opt in (allowGuests(), or a policy's `static allowGuests`).
 */
export class AccessGate implements GateContract {
  readonly #state: GateState
  readonly #user: () => Promise<Authenticatable | undefined>

  constructor(userResolver: () => Promise<Authenticatable | undefined> = defaultUser, state?: GateState) {
    this.#user = userResolver
    this.#state = state ?? { abilities: new Map(), policies: new Map(), discovered: new Map(), before: [], after: [] }
  }

  define(ability: string, callback: AbilityCallback | GateAbility): this {
    this.#state.abilities.set(ability, callback as GateAbility)
    return this
  }

  has(...abilities: string[]): boolean {
    return abilities.every((ability) => this.#state.abilities.has(ability))
  }

  policy(model: Class<unknown>, policy: Class<unknown>): this {
    this.#state.policies.set(model, policy as PolicyClass)
    return this
  }

  /** Register a discovered policy for models named `modelName` (see discoverPolicies). */
  discoveredPolicy(modelName: string, policy: PolicyClass): this {
    this.#state.discovered.set(modelName, policy)
    return this
  }

  before(callback: BeforeCallback): this {
    this.#state.before.push(callback)
    return this
  }

  after(callback: AfterCallback): this {
    this.#state.after.push(callback)
    return this
  }

  async allows(ability: string, ...args: unknown[]): Promise<boolean> {
    return (await this.inspect(ability, ...args)).allowed()
  }

  async denies(ability: string, ...args: unknown[]): Promise<boolean> {
    return !(await this.allows(ability, ...args))
  }

  /** Every ability is allowed. */
  async check(abilities: string | string[], ...args: unknown[]): Promise<boolean> {
    for (const ability of Array.isArray(abilities) ? abilities : [abilities]) if (!(await this.allows(ability, ...args))) return false
    return true
  }

  async any(abilities: string[], ...args: unknown[]): Promise<boolean> {
    for (const ability of abilities) if (await this.allows(ability, ...args)) return true
    return false
  }

  async none(abilities: string[], ...args: unknown[]): Promise<boolean> {
    return !(await this.any(abilities, ...args))
  }

  async authorize(ability: string, ...args: unknown[]): Promise<void> {
    ;(await this.inspect(ability, ...args)).authorize()
  }

  /** The decision as a GateResponse (message, code and status included). */
  async inspect(ability: string, ...args: unknown[]): Promise<GateResponse> {
    const result = await this.raw(ability, ...args)
    return result instanceof GateResponse ? result : result === true ? GateResponse.allow() : GateResponse.deny()
  }

  /** before callbacks, then the policy or ability, then after callbacks (which only fill an undecided result). */
  async raw(ability: string, ...args: unknown[]): Promise<boolean | GateResponse | undefined> {
    const user = await this.#user()
    let result: boolean | GateResponse | undefined
    for (const before of this.#state.before) {
      result = normalize(await before(user, ability, ...args))
      if (result !== undefined) break
    }
    if (result === undefined) result = await this.#callAuthCallback(user, ability, args)
    for (const after of this.#state.after) {
      const afterResult = normalize(await after(user, ability, result, ...args))
      result ??= afterResult
    }
    return result
  }

  forUser(user: Authenticatable | undefined): AccessGate {
    return new AccessGate(async () => user, this.#state)
  }

  abilities(): Record<string, GateAbility> {
    return Object.fromEntries(this.#state.abilities)
  }

  policies(): Map<Class<unknown>, PolicyClass> {
    return new Map(this.#state.policies)
  }

  /** The policy class for a model instance, a model class, or a model name. */
  getPolicyFor(target: unknown): PolicyClass | undefined {
    if (typeof target === 'string') {
      const name = baseName(target)
      for (const [model, policy] of this.#state.policies) if (model.name === name) return policy
      return this.#state.discovered.get(name)
    }
    let cls: unknown = typeof target === 'function' ? target : typeof target === 'object' && target !== null ? target.constructor : undefined
    for (; typeof cls === 'function' && cls !== Object && cls !== Function.prototype; cls = Object.getPrototypeOf(cls)) {
      const explicit = this.#state.policies.get(cls as Class<unknown>)
      if (explicit !== undefined) return explicit
      for (const name of this.#namesOf(cls as Class<unknown>)) {
        const discovered = this.#state.discovered.get(name)
        if (discovered !== undefined) return discovered
      }
    }
    return undefined
  }

  async #callAuthCallback(user: Authenticatable | undefined, ability: string, args: unknown[]): Promise<boolean | GateResponse | undefined> {
    const policyClass = args.length > 0 ? this.getPolicyFor(args[0]) : undefined
    if (policyClass !== undefined) {
      const policy = this.#instantiate(policyClass)
      const guestsAllowed = (method: string) =>
        user !== undefined || policyClass.allowGuests === true || (Array.isArray(policyClass.allowGuests) && policyClass.allowGuests.includes(method))
      if (typeof policy.before === 'function' && guestsAllowed('before')) {
        const before = normalize(await policy.before(user, ability, ...args))
        if (before !== undefined) return before
      }
      const method = Str.camel(ability)
      if (typeof policy[method] === 'function') {
        if (!guestsAllowed(method)) return false
        // A class or a model name as the first argument only selects the policy (Laravel removes it).
        const policyArgs = typeof args[0] === 'function' || typeof args[0] === 'string' ? args.slice(1) : args
        return normalize(await policy[method](user, ...policyArgs))
      }
    }
    const callback = this.#state.abilities.get(ability)
    if (callback === undefined) return undefined
    if (Array.isArray(callback)) {
      const [cls, method] = callback as readonly [PolicyClass, string]
      const target = this.#instantiate(cls)
      if (typeof target[method] !== 'function') return false
      if (user === undefined && cls.allowGuests !== true && !(Array.isArray(cls.allowGuests) && cls.allowGuests.includes(method))) return false
      return normalize(await target[method](user, ...args))
    }
    const fn = callback as (user: Authenticatable | undefined, ...args: unknown[]) => AbilityResult
    if (user === undefined && (fn as unknown as Record<symbol, unknown>)[GUESTS] !== true) return false
    return normalize(await fn(user, ...args))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  #instantiate(cls: PolicyClass): any {
    const container = currentContainer()
    return container === undefined ? new cls() : container.make(cls)
  }

  #namesOf(cls: Class<unknown>): string[] {
    const container = currentContainer()
    const registered = container?.bound(ClassRegistry) ? container.make(ClassRegistry).nameOf(cls) : undefined
    return registered === undefined ? [cls.name] : [baseName(registered), cls.name]
  }
}
