/** A typed, runtime-unique key for container bindings. */
export interface Token<T> {
  readonly id: symbol
  readonly description: string
  /** Phantom field: only carries T at the type level. Never set at runtime. */
  readonly __type?: T
}

export function token<T>(description: string): Token<T> {
  return Object.freeze({ id: Symbol.for(`oriel:${description}`), description })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Class<T> = abstract new (...args: any[]) => T
export type Abstract<T> = Token<T> | Class<T>
export type Factory<T> = (container: Container) => T
export type Concrete<T> = Factory<T> | (new () => T)

export interface Container {
  /** New instance on every make(). A class with no concrete binds to itself (constructed with no args). Root only; throws on a scope. */
  bind<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void
  /** One instance for the life of this container and its scopes. Root only; throws on a scope. */
  singleton<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void
  /** One instance per scope (e.g. per HTTP request or queue job). Root only; throws on a scope. */
  scoped<T>(abstract: Abstract<T>, concrete?: Concrete<T>): void
  /** Register an existing object as a shared instance. Returns it. On a scope it stays local to that scope. */
  instance<T>(abstract: Abstract<T>, instance: T): T
  /** Resolve. Unbound classes are constructed with `new Class()`. Unbound tokens throw BindingResolutionError. */
  make<T>(abstract: Abstract<T>): T
  bound(abstract: Abstract<unknown>): boolean
  resolved(abstract: Abstract<unknown>): boolean
  /** Decorate or replace an instance each time it's resolved (applied before resolving callbacks). Root only; throws on a scope. */
  extend<T>(abstract: Abstract<T>, extender: (instance: T, container: Container) => T): void
  /** Called after each resolution of the abstract. Root only; throws on a scope. */
  resolving<T>(abstract: Abstract<T>, callback: (instance: T, container: Container) => void): void
  forgetInstance(abstract: Abstract<unknown>): void
  /** A child container: shares bindings and singletons with its parent, and has its own scoped instances. Bindings can't be registered on it. */
  createScope(): Container
  /** Run fn with this container as the "current" one for inject(), helpers and facades (AsyncLocalStorage). */
  run<R>(fn: () => R): R
}
export const Container = token<Container>('Container.Container')
