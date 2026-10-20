import {
  LiveManager,
  UrlGenerator,
  ValidationFactory,
  type Class,
  type InferValidatedType,
  type MessageBag,
  type RouteArguments,
  type RouteName,
  type Rules,
} from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { LiveError } from './errors'
import { forgetComputed } from './metadata'
import { isCallable } from './security'

/** Marks Live component classes (Symbol.for, so two copies of the package agree). */
export const COMPONENT: unique symbol = Symbol.for('oriel:live.component') as never

/** A browser event queued by dispatch(). `to` is resolved to a component name when the effects are built. */
export interface QueuedDispatch {
  name: string
  params: Record<string, unknown>
  self?: true
  to?: string | Class<Component>
}

/** Per-request bookkeeping of one component instance. Kept outside the instance so it never becomes state. */
export interface ComponentState {
  id: string
  name: string
  errors: Record<string, string[]>
  dispatches: QueuedDispatch[]
  redirect?: string
  redirectUsingNavigate?: true
  skipRender: boolean
}

const states = new WeakMap<object, ComponentState>()

/** The bookkeeping of an instance, created on first use (an instance built by the router has none yet). */
export function stateOf(component: object): ComponentState {
  let state = states.get(component)
  if (state === undefined) states.set(component, (state = { id: '', name: '', errors: {}, dispatches: [], skipRender: false }))
  return state
}

/** Whether `value` is a class extending Component. */
export function isComponentClass(value: unknown): value is Class<Component> {
  return typeof value === 'function' && (value as unknown as Record<symbol, unknown>)[COMPONENT] === true
}

/** The validation errors of a component (Laravel's MessageBag), for render(): `this.errors.first('title')`. */
export class ErrorBag implements MessageBag {
  constructor(private readonly messages: Record<string, string[]>) {}

  /** The field's own messages: a field named `constructor` or `toString` doesn't reach Object's. */
  #own(key: string): string[] | undefined {
    return Object.hasOwn(this.messages, key) ? this.messages[key] : undefined
  }

  /** Adds to the component's errors, as addError() does. */
  add(key: string, message: string): void {
    const messages = this.#own(key)
    if (messages !== undefined) messages.push(message)
    else Object.defineProperty(this.messages, key, { value: [message], enumerable: true, writable: true, configurable: true })
  }

  has(key: string): boolean {
    return (this.#own(key)?.length ?? 0) > 0
  }

  first(key?: string): string | undefined {
    return key === undefined ? this.all()[0] : this.#own(key)?.[0]
  }

  get(key: string): string[] {
    return [...(this.#own(key) ?? [])]
  }

  all(): string[] {
    return Object.values(this.messages).flat()
  }

  any(): boolean {
    return !this.isEmpty()
  }

  isEmpty(): boolean {
    return this.count() === 0
  }

  count(): number {
    return this.all().length
  }

  toObject(): Record<string, string[]> {
    return Object.fromEntries(Object.entries(this.messages).map(([key, messages]) => [key, [...messages]]))
  }
}

/** What dispatch() returns: `this.dispatch('saved').self()` or `.to(Sidebar)`. */
export class PendingEvent {
  constructor(private readonly event: QueuedDispatch) {}

  /** Only this component's own listeners receive the event. */
  self(): this {
    this.event.self = true
    delete this.event.to
    return this
  }

  /** Only components of this class (or registered name) receive the event. */
  to(component: string | Class<Component>): this {
    this.event.to = component
    delete this.event.self
    return this
  }
}

/**
 * A Live component (Livewire 3): public fields are its state, public methods are actions the browser can call, and
 * render() returns its TSX. Lifecycle hooks, all optional: `boot()`, `mount(params)`, `hydrate()`, `dehydrate()`,
 * `updating(name, value)`/`updated(name, value)` and per property `updatingTitle(value)`/`updatedTitle(value)`,
 * `rendering()`/`rendered(html)`. Fields that must not be state use `#private` syntax.
 */
export abstract class Component {
  static readonly [COMPONENT] = true

  /** The view that wraps a full-page component (default: config `live.layout`). */
  static layout?: string
  /** The page title passed to the layout as `title`. */
  static title?: string
  /**
   * Livewire's #[Lazy]: every embed (and the full page) renders the placeholder first and mounts once the browser shows
   * it. `<Live component={…} lazy={false} />` mounts one at once. The placeholder is the component's
   * `placeholder(params)` method (TSX), else the `live.lazy_placeholder` view, else an empty `<div>`: give it the root
   * element the component renders.
   */
  static lazy?: boolean
  /** Static fallbacks for runtimes without decorators: { event: 'method' }, locked names, computed getter names. */
  static listeners?: Record<string, string>
  static locked?: string[]
  static computed?: string[]

  abstract render(): unknown

  getId(): string {
    return stateOf(this).id
  }

  getName(): string {
    return stateOf(this).name
  }

  /** Dispatches a browser event; every component listening for it (@On) runs its handler. */
  dispatch(name: string, params: Record<string, unknown> = {}): PendingEvent {
    const event: QueuedDispatch = { name, params }
    stateOf(this).dispatches.push(event)
    return new PendingEvent(event)
  }

  /** Sends the browser to `url` after this request; `navigate` uses o:navigate instead of a full page load. */
  redirect(url: string, options: { navigate?: boolean } = {}): void {
    const state = stateOf(this)
    state.redirect = url
    if (options.navigate === true) state.redirectUsingNavigate = true
    else delete state.redirectUsingNavigate
  }

  /**
   * redirect() to a named route: `this.redirectRoute('posts.show', post, { navigate: true })`. Once `oriel
   * route:types` has run, the name and the route's parameters are checked, as route()'s are.
   */
  redirectRoute<N extends RouteName>(name: N, ...args: RouteArguments<N, [options?: { navigate?: boolean }]>): void {
    const [parameters, options = {}] = args as [parameters?: unknown, options?: { navigate?: boolean }]
    this.redirect(inject(UrlGenerator).route(name, parameters), options)
  }

  /**
   * Validates the public state. On success clears the error bag and returns the validated data, typed from the rules
   * (`await this.validate({ title: 'required|string' })` is `{ title: string }`); on failure fills the error bag and
   * throws (the rest of the action is skipped and the component re-renders with `errors`).
   */
  async validate<const R extends Rules>(rules: R, messages?: Record<string, string>, attributes?: Record<string, string>): Promise<InferValidatedType<R>> {
    const validator = inject(ValidationFactory).make(Object.fromEntries(Object.entries(this)), rules, messages, attributes)
    try {
      const data = await validator.validated<InferValidatedType<R>>()
      stateOf(this).errors = {}
      return data
    } catch (error) {
      const errors = (error as { kind?: unknown; errors?: Record<string, string[]> }).errors
      if ((error as { kind?: unknown }).kind === 'Validation' && errors !== undefined) stateOf(this).errors = { ...errors }
      throw error
    }
  }

  addError(key: string, message: string): void {
    this.errors.add(key, message)
  }

  /** Clears every error, or only those of `keys`. */
  resetErrorBag(...keys: string[]): void {
    const state = stateOf(this)
    if (keys.length === 0) state.errors = {}
    else for (const key of keys) delete state.errors[key]
  }

  get errors(): ErrorBag {
    return new ErrorBag(stateOf(this).errors)
  }

  /** Puts public properties (all of them when none are named) back to their initial values. */
  reset(...properties: string[]): void {
    const fresh = new (this.constructor as new () => Record<string, unknown>)()
    const names = properties.length > 0 ? properties : Object.keys(this)
    for (const name of names) if (Object.hasOwn(fresh, name)) (this as unknown as Record<string, unknown>)[name] = fresh[name]
    forgetComputed(this)
  }

  /** Keeps the current HTML: the response carries the new state but no `html` effect. */
  skipRender(): void {
    stateOf(this).skipRender = true
  }

  /**
   * An action for an `o:` directive, typed against its method: `o:click={this.$action(this.delete, tag.id)}` writes
   * `delete(5)`, and a string where `delete` takes a number is a type error. The arguments are written as JSON, the
   * trailing `undefined` ones left out so the method's defaults apply. The method must be one of this component's
   * actions (a public method of its class, not a hook and not @Locked); anything else throws while rendering.
   */
  $action<P extends unknown[]>(method: (...params: P) => unknown, ...params: NoInfer<P>): string {
    const name = typeof method === 'function' ? method.name : ''
    if (name === '' || (this as unknown as Record<string, unknown>)[name] !== method || !isCallable(this, name)) {
      throw new LiveError(
        `[${name === '' ? 'anonymous function' : name}] is not an action of [${this.getName() || this.constructor.name}]: pass one of its public methods, as in this.$action(this.save).`,
      )
    }
    let count = params.length
    while (count > 0 && params[count - 1] === undefined) count--
    return count === 0 ? name : `${name}(${params.slice(0, count).map((param) => JSON.stringify(param) ?? 'null').join(', ')})`
  }

  /** A full-page component as a route action: Route.get('/counter', Counter). Route parameters go to mount(). */
  async __invoke(): Promise<unknown> {
    return inject(LiveManager).page(this)
  }
}
