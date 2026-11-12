import { AssertionError } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import { CookieJar, LiveManager, Session, token, type Class, type LiveEffects } from '@orieljs/contracts'
import { Container, currentContainer, inject } from '@orieljs/container'
import { stateOf, type Component } from './Component'
import { trackFlash } from './flash'
import { escapeAttribute, stripTags } from './html'
import type { ComponentResult, LiveComponentManager } from './LiveComponentManager'
import { uploadedFileFrom } from './uploads'
import { uploadForTest } from './WithFileUploads'

const fail = (message: string, actual?: unknown, expected?: unknown): never => {
  throw new AssertionError({ message, actual, expected, operator: 'live' })
}

const getPath = (target: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((node, segment) => (typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[segment] : undefined), target)

/**
 * Runs Live.test()'s mount and each update. The testing package binds one for every test, so they run in a request
 * scope like the test's HTTP requests (a request, the carried session, actingAs users) and what they change carries
 * on to the next request. Without one they run in the current scope.
 */
export type TestRequestScope = <T>(run: () => Promise<T>) => Promise<T>
export const TestRequestScope = token<TestRequestScope>('Testing.RequestScope')

function requestScope(): TestRequestScope {
  const container = currentContainer() ?? Container.getInstance()
  return container?.bound(TestRequestScope) === true ? container.make(TestRequestScope) : (run) => run()
}

/** The session of the current scope, when one is bound and resolvable. */
function currentSession(): Session | undefined {
  const container = currentContainer()
  if (container?.bound(Session) !== true) return undefined
  try {
    return container.make(Session)
  } catch {
    return undefined
  }
}

/** The cookies queued in the current scope, by name; null for one being deleted. */
function queuedCookies(): Record<string, string | null> {
  const container = currentContainer()
  if (container?.bound(CookieJar) !== true) return {}
  try {
    return Object.fromEntries(container.make(CookieJar).queued().map((cookie) => [cookie.name, cookie.minutes < 0 ? null : cookie.value]))
  } catch {
    return {} // the jar is per request, and without a test's request scope there is none
  }
}

/**
 * Livewire's Livewire::test(): drives one component through the real mount → snapshot → checksum → update pipeline
 * (no HTTP), inside the test's request scope. Actions are async (`await counter.call('increment')`); assertions are
 * sync and return `this`.
 */
export class Testable<C extends Component = Component> {
  #snapshot: string
  #html: string
  #effects: LiveEffects
  #instance: C
  #cookies: Record<string, string | null>

  private constructor(
    private readonly manager: LiveComponentManager,
    private readonly scope: TestRequestScope,
    result: ComponentResult,
    cookies: Record<string, string | null>,
  ) {
    this.#snapshot = JSON.stringify(result.snapshot)
    this.#html = result.html ?? ''
    this.#effects = result.effects
    this.#instance = result.instance as C
    this.#cookies = cookies
  }

  /**
   * Mounts `component` with `params`, as `<Live component={…} {...params} />` would. A lazy component mounts at once
   * (Livewire's withoutLazyLoading()); `{ lazy: true }` renders its placeholder, and `call('__lazyLoad', …)` loads it.
   */
  static async create<C extends Component>(component: Class<C> | string, params: Record<string, unknown> = {}): Promise<Testable<C>> {
    const scope = requestScope()
    const manager = inject(LiveManager) as unknown as LiveComponentManager
    const { result, cookies } = await scope(async () => {
      const result = await manager.mountComponent(component, { lazy: false, ...params })
      return { result, cookies: queuedCookies() }
    })
    return new Testable<C>(manager, scope, result, cookies)
  }

  /** The component instance after the last request. */
  instance(): C {
    return this.#instance
  }

  /** A public property (dotted paths reach into arrays and objects). */
  get<T = unknown>(path: string): T {
    return getPath(this.#instance, path) as T
  }

  /** The last rendered HTML, without the o:id, o:snapshot and o:effects attributes (Livewire strips them too). */
  html(): string {
    return this.#html.replace(/ o:(id|snapshot|effects)="[^"]*"/g, '')
  }

  /** The effects of the last request. */
  effects(): LiveEffects {
    return this.#effects
  }

  /** The cookies the last request queued, by name; null for one it deleted. */
  cookies(): Record<string, string | null> {
    return { ...this.#cookies }
  }

  /**
   * Sets public properties through an update. A file (a FakeFile) or an array of files is uploaded as `o:model` on a
   * file input does it: the upload rules, the temporary disk, then a TemporaryUploadedFile (or an array) in the
   * property, or the upload's errors on it (Livewire's).
   */
  async set(path: string | Record<string, unknown>, value?: unknown): Promise<this> {
    const files = [value].flat()
    if (typeof path === 'string' && files.length > 0 && files.every((file) => file instanceof Blob)) return this.upload(path, files as Blob[], Array.isArray(value))
    return this.#update(typeof path === 'string' ? { [path]: value } : path, [])
  }

  /** Uploads `files` into the property `name` (an array when `multiple`), as the browser's upload calls do. */
  async upload(name: string, files: readonly Blob[], multiple = false): Promise<this> {
    const info = files.map((file) => ({ name: (file as { name?: string }).name ?? '', size: file.size, type: file.type }))
    await this.#update({}, [{ method: '_startUpload', params: [name, info, multiple] }])
    const outcome = await this.scope(async () => uploadForTest(await Promise.all(files.map((file) => uploadedFileFrom(file)))))
    if ('errors' in outcome) return this.#update({}, [{ method: '_uploadErrored', params: [name, outcome.errors, multiple] }])
    return this.#update({}, [{ method: '_finishUpload', params: [name, outcome.references, multiple] }])
  }

  async call(method: string, ...params: unknown[]): Promise<this> {
    return this.#update({}, [{ method, params }])
  }

  async toggle(path: string): Promise<this> {
    return this.#update({}, [{ method: '$toggle', params: [path] }])
  }

  /** Dispatches an event to this component, as the browser does for its listeners. */
  async dispatch(event: string, params: Record<string, unknown> = {}): Promise<this> {
    return this.#update({}, [{ method: '__dispatch', params: [event, params] }])
  }

  async refresh(): Promise<this> {
    return this.#update({}, [{ method: '$refresh', params: [] }])
  }

  async #update(updates: Record<string, unknown>, calls: Array<{ method: string; params: unknown[] }>): Promise<this> {
    // As an update request: a status flashed by the action is gone on the next request unless it redirects. The
    // test's request scope never saves its session, so the flash is forgotten once rendered.
    const { result, cookies } = await this.scope(async () => {
      const flashed = trackFlash(currentSession(), { saved: false })
      const updated = await this.manager.updateComponent(this.#snapshot, updates, calls)
      flashed(updated.effects.redirect !== undefined)
      return { result: updated, cookies: queuedCookies() }
    })
    this.#cookies = cookies
    this.#snapshot = JSON.stringify(result.snapshot)
    if (result.html !== undefined) this.#html = result.html
    this.#effects = result.effects
    this.#instance = result.instance as C
    return this
  }

  assertSet(path: string, value: unknown): this {
    const actual = this.get(path)
    if (!isDeepStrictEqual(actual, value)) fail(`Failed asserting that property [${path}] is set to the expected value.`, actual, value)
    return this
  }

  assertNotSet(path: string, value: unknown): this {
    if (isDeepStrictEqual(this.get(path), value)) fail(`Failed asserting that property [${path}] is not set to the given value.`, this.get(path), value)
    return this
  }

  /** Each value, HTML-escaped, appears in the rendered HTML. */
  assertSee(...values: string[]): this {
    for (const value of values) if (!this.html().includes(escapeAttribute(value))) fail(`Failed asserting that [${value}] is in the rendered HTML.`, this.html(), value)
    return this
  }

  assertDontSee(...values: string[]): this {
    for (const value of values) if (this.html().includes(escapeAttribute(value))) fail(`Failed asserting that [${value}] is not in the rendered HTML.`, this.html(), value)
    return this
  }

  /** Each value appears in the rendered HTML as written (not escaped). */
  assertSeeHtml(...values: string[]): this {
    for (const value of values) if (!this.html().includes(value)) fail(`Failed asserting that [${value}] is in the rendered HTML.`, this.html(), value)
    return this
  }

  /** Each value, HTML-escaped, appears in the rendered text: the HTML with its tags stripped (Livewire's assertSeeText). */
  assertSeeText(...values: string[]): this {
    const text = stripTags(this.html())
    for (const value of values) if (!text.includes(escapeAttribute(value))) fail(`Failed asserting that [${value}] is in the rendered text.`, text, value)
    return this
  }

  assertDontSeeText(...values: string[]): this {
    const text = stripTags(this.html())
    for (const value of values) if (text.includes(escapeAttribute(value))) fail(`Failed asserting that [${value}] is not in the rendered text.`, text, value)
    return this
  }

  assertDispatched(name: string, params?: Record<string, unknown>): this {
    const dispatched = (this.#effects.dispatches ?? []).filter((event) => event.name === name)
    if (dispatched.length === 0) fail(`Failed asserting that an event [${name}] was dispatched.`, this.#effects.dispatches ?? [], name)
    if (params !== undefined && !dispatched.some((event) => isDeepStrictEqual(event.params, params))) {
      fail(`Failed asserting that event [${name}] was dispatched with the expected params.`, dispatched.map((event) => event.params), params)
    }
    return this
  }

  assertNotDispatched(name: string): this {
    if ((this.#effects.dispatches ?? []).some((event) => event.name === name)) fail(`Failed asserting that an event [${name}] was not dispatched.`)
    return this
  }

  /** The error bag has errors for every key given (or any error at all with no keys). */
  assertHasErrors(keys: string | string[] = []): this {
    const errors = stateOf(this.#instance).errors
    const wanted = [keys].flat()
    if (wanted.length === 0 && Object.keys(errors).length === 0) fail('Component has no errors.', errors)
    for (const key of wanted) if ((errors[key]?.length ?? 0) === 0) fail(`Component missing error: ${key}`, errors, key)
    return this
  }

  /** No errors for the keys given (or none at all with no keys). */
  assertHasNoErrors(keys: string | string[] = []): this {
    const errors = stateOf(this.#instance).errors
    const wanted = [keys].flat()
    const found = wanted.length === 0 ? Object.keys(errors).filter((key) => (errors[key]?.length ?? 0) > 0) : wanted.filter((key) => (errors[key]?.length ?? 0) > 0)
    if (found.length > 0) fail(`Component has errors: "${found.join('", "')}"`, errors)
    return this
  }

  assertRedirect(url?: string): this {
    const redirect = this.#effects.redirect
    if (redirect === undefined) fail('Component did not perform a redirect.')
    if (url !== undefined && redirect !== url) fail('Component redirected to an unexpected URL.', redirect, url)
    return this
  }

  assertNoRedirect(): this {
    if (this.#effects.redirect !== undefined) fail('Component performed a redirect.', this.#effects.redirect)
    return this
  }

  /** The last call returned `value`. */
  assertReturned(value: unknown): this {
    const returned = this.#effects.returns?.at(-1)
    if (!isDeepStrictEqual(returned, value)) fail('Failed asserting that the method returned the expected value.', returned, value)
    return this
  }
}
