import { Container as ContainerToken, type Abstract, type Concrete, type Container as ContainerContract, type Factory } from '@orieljs/contracts'
import { building, GLOBAL_KEY, storage } from './context'
import { describe } from './describe'
import { BindingResolutionError, CircularDependencyError } from './errors'

type Key = unknown
type Lifetime = 'transient' | 'singleton' | 'scoped'
interface Binding { lifetime: Lifetime; factory: Factory<unknown> }
type Extender = (instance: unknown, c: ContainerContract) => unknown
type Callback = (instance: unknown, c: ContainerContract) => void

interface SharedState {
  bindings: Map<Key, Binding>
  extenders: Map<Key, Extender[]>
  resolving: Map<Key, Callback[]>
  resolved: Set<Key>
}

const globals = globalThis as unknown as Record<symbol, Container | undefined>

const keyOf = (abstract: Abstract<unknown>): Key => (typeof abstract === 'function' ? abstract : abstract.id)
const isClass = (fn: unknown): fn is new () => unknown =>
  typeof fn === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(fn))

export class Container implements ContainerContract {
  static getInstance(): Container | undefined {
    return globals[GLOBAL_KEY]
  }
  static setInstance(container: Container | undefined): void {
    globals[GLOBAL_KEY] = container
  }

  protected readonly shared: SharedState
  protected readonly root: Container
  protected readonly parent: Container | undefined
  protected readonly local = new Map<Key, unknown>()

  constructor(parent?: Container) {
    this.parent = parent
    this.root = parent?.root ?? this
    this.shared = parent?.shared ?? { bindings: new Map(), extenders: new Map(), resolving: new Map(), resolved: new Set() }
    // Every container (root or scope) resolves "the container" as itself, by token and by class.
    this.local.set(keyOf(ContainerToken), this)
    this.local.set(Container, this)
  }

  bind<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void {
    this.#assertRoot('bind')
    this.#addBinding(abstract, concrete, 'transient')
  }
  singleton<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void {
    this.#assertRoot('singleton')
    this.#addBinding(abstract, concrete, 'singleton')
  }
  scoped<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void {
    this.#assertRoot('scoped')
    this.#addBinding(abstract, concrete, 'scoped')
  }

  instance<T>(abstract: Abstract<T>, instance: T): T {
    const key = keyOf(abstract)
    this.local.set(key, instance)
    // A scope's instances are its own business: only the root records them in the shared resolved set.
    if (this === this.root) this.shared.resolved.add(key)
    return instance
  }

  make<T>(abstract: Abstract<T>): T {
    const key = keyOf(abstract)
    const owner = this.#owning(key)
    if (owner) return owner.local.get(key) as T

    const binding = this.shared.bindings.get(key) ?? this.#implicitBinding(abstract)
    if (binding.lifetime === 'scoped' && this === this.root) {
      throw new BindingResolutionError(
        `Scoped binding [${describe(abstract)}] was resolved outside a scope. Resolve it inside app.createScope().run(...), and don't inject scoped services into singletons.`,
      )
    }
    const builder = binding.lifetime === 'singleton' ? this.root : this
    const instance = builder.build(abstract, key, binding)

    if (binding.lifetime === 'singleton') this.root.local.set(key, instance)
    if (binding.lifetime === 'scoped') this.local.set(key, instance)
    return instance as T
  }

  bound(abstract: Abstract<unknown>): boolean {
    const key = keyOf(abstract)
    return this.shared.bindings.has(key) || this.#owning(key) !== undefined
  }

  resolved(abstract: Abstract<unknown>): boolean {
    const key = keyOf(abstract)
    return this.shared.resolved.has(key) || this.#owning(key) !== undefined
  }

  extend<T>(abstract: Abstract<T>, extender: (instance: T, container: ContainerContract) => T): void {
    this.#assertRoot('extend')
    const key = keyOf(abstract)
    const list = this.shared.extenders.get(key) ?? []
    list.push(extender as Extender)
    this.shared.extenders.set(key, list)
    if (this.local.has(key)) this.local.set(key, extender(this.local.get(key) as T, this))
  }

  resolving<T>(abstract: Abstract<T>, callback: (instance: T, container: ContainerContract) => void): void {
    this.#assertRoot('resolving')
    const key = keyOf(abstract)
    const list = this.shared.resolving.get(key) ?? []
    list.push(callback as Callback)
    this.shared.resolving.set(key, list)
  }

  forgetInstance(abstract: Abstract<unknown>): void {
    this.local.delete(keyOf(abstract))
  }

  /** Scopes are always plain Containers (never subclasses such as Application). */
  createScope(): Container {
    return new Container(this)
  }

  run<R>(fn: () => R): R {
    return storage.run(this, fn)
  }

  /** The nearest container in this -> parent scopes -> root that holds an instance for the key. */
  #owning(key: Key): Container | undefined {
    if (this.local.has(key)) return this
    return this.parent === undefined ? undefined : this.parent.#owning(key)
  }

  /** Bindings, extenders and callbacks are app-wide state: a request scope must never write them. */
  #assertRoot(method: string): void {
    if (this !== this.root) {
      throw new Error(
        `Cannot register bindings on a request scope (${method}). Register them on the application in a service provider; use instance() for per-request values.`,
      )
    }
  }

  #addBinding(abstract: Abstract<unknown>, concrete: Concrete<unknown> | undefined, lifetime: Lifetime): void {
    const key = keyOf(abstract)
    let factory: Factory<unknown>
    if (concrete === undefined) {
      if (typeof abstract !== 'function') throw new TypeError(`bind(${describe(abstract)}) needs a concrete: tokens can't be constructed`)
      factory = () => new (abstract as new () => unknown)()
    } else if (isClass(concrete)) {
      factory = () => new concrete()
    } else {
      factory = concrete as Factory<unknown>
    }
    this.shared.bindings.set(key, { lifetime, factory })
    this.local.delete(key)
  }

  #implicitBinding(abstract: Abstract<unknown>): Binding {
    if (typeof abstract === 'function') {
      return { lifetime: 'transient', factory: () => new (abstract as new () => unknown)() }
    }
    throw new BindingResolutionError(
      `Target [${abstract.description}] is not bound. Is its service provider registered in bootstrap/providers.ts?`,
    )
  }

  protected build(abstract: Abstract<unknown>, key: Key, binding: Binding): unknown {
    const stackIndex = building.keys.indexOf(key)
    if (stackIndex !== -1) {
      const chain = [...building.names.slice(stackIndex), describe(abstract)]
      throw new CircularDependencyError(chain)
    }
    building.keys.push(key)
    building.names.push(describe(abstract))
    building.containers.push(this)
    try {
      let instance = binding.factory(this)
      for (const extender of this.shared.extenders.get(key) ?? []) instance = extender(instance, this)
      for (const callback of this.shared.resolving.get(key) ?? []) callback(instance, this)
      this.shared.resolved.add(key)
      return instance
    } finally {
      building.keys.pop()
      building.names.pop()
      building.containers.pop()
    }
  }
}
