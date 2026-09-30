import { Encrypter, UrlGenerator, type Application, type InertiaPage, type Session, type View } from '@orieljs/contracts'
import { Arr } from '@orieljs/support'
import { assert, assertStructure, containsPair, equals, escapeHtml, fail, format, isSubset, stripTags, type JsonStructure } from './assert'
import { AssertableInertia, inertiaPageOf } from './Fluent/AssertableInertia'
import { AssertableJson } from './Fluent/AssertableJson'
import { decryptCookie, isExpired, responseCookies, type ResponseCookie } from './Http/cookies'
import type { HttpClient } from './Http/HttpClient'

/** Field → messages, as Http flashes them per bag: `errors: { [bag]: { field: string[] } }`. */
type ErrorMessages = Record<string, string[]>
/** `'email'`, `['email', 'name']` or `{ email: 'must be valid' }` (message fragments). */
export type ExpectedErrors = string | string[] | Record<string, string | string[]>

/** What the HTTP client knows about the request that produced a response. */
export interface ResponseContext {
  /** The raw request sent to the kernel (redirect URLs are resolved against it). */
  request?: Request
  /** The application that handled it. */
  app?: Application
  /** The request's session after the response. */
  session?: Session
  /** Views made while handling the request, in order. */
  views?: View[]
  /** The last error the exception handler rendered. */
  exception?: unknown
  /** The client that sent the request (Inertia reloads reuse it, keeping the session and cookies). */
  client?: HttpClient
}

const REDIRECTS = new Set([201, 301, 302, 303, 307, 308])

/** Laravel's TestResponse: a Response with its body already read, plus fluent assertions. */
export class TestResponse {
  private decoded: { value: unknown } | undefined

  constructor(
    readonly baseResponse: Response,
    readonly content: string,
    readonly context: ResponseContext = {},
  ) {}

  /** Reads the body once, so every assertion is synchronous. */
  static async from(response: Response, context: ResponseContext = {}): Promise<TestResponse> {
    return new TestResponse(response, await response.text(), context)
  }

  get status(): number {
    return this.baseResponse.status
  }

  get headers(): Headers {
    return this.baseResponse.headers
  }

  /** The error the exception handler rendered for this request, if any. */
  get exception(): unknown {
    return this.context.exception
  }

  getContent(): string {
    return this.content
  }

  /** The decoded JSON body, or the value at a dot path (`data.0.id`). */
  json<T = unknown>(path?: string): T {
    if (this.decoded === undefined) {
      try {
        this.decoded = { value: JSON.parse(this.content) }
      } catch {
        fail(`Invalid JSON was returned from the route.\n\n${this.excerpt()}`)
      }
    }
    return Arr.get<T>(this.decoded.value, path)
  }

  dump(path?: string): this {
    console.log(path === undefined ? this.content : this.json(path))
    return this
  }

  // Status ------------------------------------------------------------------------------------------------

  assertStatus(status: number): this {
    if (this.status !== status) fail(this.statusMessage(`Expected response status code [${status}] but received ${this.status}.`), { actual: this.status, expected: status })
    return this
  }

  assertOk(): this { return this.assertStatus(200) }
  assertCreated(): this { return this.assertStatus(201) }
  assertAccepted(): this { return this.assertStatus(202) }
  assertMovedPermanently(): this { return this.assertStatus(301) }
  assertFound(): this { return this.assertStatus(302) }
  assertNotModified(): this { return this.assertStatus(304) }
  assertBadRequest(): this { return this.assertStatus(400) }
  assertUnauthorized(): this { return this.assertStatus(401) }
  assertPaymentRequired(): this { return this.assertStatus(402) }
  assertForbidden(): this { return this.assertStatus(403) }
  assertNotFound(): this { return this.assertStatus(404) }
  assertMethodNotAllowed(): this { return this.assertStatus(405) }
  assertNotAcceptable(): this { return this.assertStatus(406) }
  assertRequestTimeout(): this { return this.assertStatus(408) }
  assertConflict(): this { return this.assertStatus(409) }
  assertGone(): this { return this.assertStatus(410) }
  assertUnsupportedMediaType(): this { return this.assertStatus(415) }
  assertUnprocessable(): this { return this.assertStatus(422) }
  assertTooManyRequests(): this { return this.assertStatus(429) }
  assertInternalServerError(): this { return this.assertStatus(500) }
  assertServiceUnavailable(): this { return this.assertStatus(503) }

  /** 204 (or `status`) with an empty body. */
  assertNoContent(status = 204): this {
    this.assertStatus(status)
    assert(this.content === '', 'Response content is not empty.', { actual: this.content, expected: '' })
    return this
  }

  assertSuccessful(): this {
    assert(this.status >= 200 && this.status < 300, () => this.statusMessage(`Expected response status code [>=200, <300] but received ${this.status}.`))
    return this
  }

  assertClientError(): this {
    assert(this.status >= 400 && this.status < 500, () => this.statusMessage(`Expected response status code [>=400, <500] but received ${this.status}.`))
    return this
  }

  assertServerError(): this {
    assert(this.status >= 500 && this.status < 600, () => this.statusMessage(`Expected response status code [>=500, <600] but received ${this.status}.`))
    return this
  }

  // Redirects ---------------------------------------------------------------------------------------------

  /** A redirect status (201, 301, 302, 303, 307, 308); with `uri`, the Location must match it. */
  assertRedirect(uri?: string): this {
    assert(REDIRECTS.has(this.status), () => this.statusMessage(`Expected response status code [201, 301, 302, 303, 307, 308] but received ${this.status}.`))
    if (uri !== undefined) this.assertLocation(uri)
    return this
  }

  assertRedirectContains(uri: string): this {
    this.assertRedirect()
    const location = this.headers.get('Location') ?? ''
    assert(location.includes(uri), `Redirect location [${location}] does not contain [${uri}].`)
    return this
  }

  /** Relative and absolute forms of the same URL are equal (both are resolved against the request URL). */
  assertLocation(uri: string): this {
    const actual = this.absolute(this.headers.get('Location') ?? '')
    const expected = this.absolute(uri)
    assert(actual === expected, `Failed asserting that the redirect location [${actual}] equals [${expected}].`, { actual, expected })
    return this
  }

  // Headers -----------------------------------------------------------------------------------------------

  assertHeader(name: string, value?: string): this {
    const actual = this.headers.get(name)
    assert(actual !== null, `Header [${name}] not present on response.`)
    if (value !== undefined) assert(actual === value, `Header [${name}] was found, but value [${actual}] does not match [${value}].`, { actual, expected: value })
    return this
  }

  assertHeaderMissing(name: string): this {
    assert(!this.headers.has(name), `Unexpected header [${name}] is present on response.`)
    return this
  }

  /** Content-Disposition: attachment (optionally with this file name). */
  assertDownload(filename?: string): this {
    const disposition = this.headers.get('Content-Disposition') ?? ''
    assert(/^attachment/i.test(disposition), 'Response does not offer a file download.')
    if (filename !== undefined) {
      assert(disposition.includes(`filename="${filename}"`) || disposition.includes(`filename=${filename}`), `Expected file [${filename}] is not present in Content-Disposition header [${disposition}].`)
    }
    return this
  }

  // Content -----------------------------------------------------------------------------------------------

  assertContent(value: string): this {
    assert(this.content === value, 'Response content does not match.', { actual: this.content, expected: value })
    return this
  }

  /** The content contains the value(s); values are HTML-escaped first unless `escape` is false (Laravel). */
  assertSee(value: string | string[], escape = true): this {
    for (const needle of this.needles(value, escape)) {
      assert(this.content.includes(needle), `Failed asserting that the response contains [${needle}].\n\n${this.excerpt()}`)
    }
    return this
  }

  assertDontSee(value: string | string[], escape = true): this {
    for (const needle of this.needles(value, escape)) {
      assert(!this.content.includes(needle), `Failed asserting that the response does not contain [${needle}].\n\n${this.excerpt()}`)
    }
    return this
  }

  assertSeeInOrder(values: string[], escape = true): this {
    return this.inOrder(this.content, this.needles(values, escape))
  }

  /** Like assertSee, against the content with its tags stripped. */
  assertSeeText(value: string | string[], escape = true): this {
    const text = stripTags(this.content)
    for (const needle of this.needles(value, escape)) {
      assert(text.includes(needle), `Failed asserting that the response text contains [${needle}].\n\n${this.excerpt(text)}`)
    }
    return this
  }

  assertDontSeeText(value: string | string[], escape = true): this {
    const text = stripTags(this.content)
    for (const needle of this.needles(value, escape)) {
      assert(!text.includes(needle), `Failed asserting that the response text does not contain [${needle}].`)
    }
    return this
  }

  assertSeeTextInOrder(values: string[], escape = true): this {
    return this.inOrder(stripTags(this.content), this.needles(values, escape))
  }

  // JSON --------------------------------------------------------------------------------------------------

  /**
   * The response JSON contains `data` (a subset match: extra keys in the response are fine), or fluent
   * assertions: assertJson(json => json.has('data', 3).etc()).
   */
  assertJson(data: Record<string, unknown> | unknown[] | ((json: AssertableJson) => unknown)): this {
    if (typeof data === 'function') {
      const json = AssertableJson.fromJson(this.json())
      data(json)
      if (!Array.isArray(json.toArray())) json.interacted()
      return this
    }
    const actual = this.json()
    assert(isSubset(data, actual), 'Unable to find the expected JSON subset in the response.', { actual, expected: data })
    return this
  }

  // Inertia -----------------------------------------------------------------------------------------------

  /**
   * An Inertia page response, with optional fluent assertions over its props. An async callback (reload(),
   * loadDeferredProps()) makes this return a promise: await it.
   */
  assertInertia(callback: (page: AssertableInertia) => Promise<unknown>): Promise<this>
  assertInertia(callback?: (page: AssertableInertia) => unknown): this
  assertInertia(callback?: (page: AssertableInertia) => unknown): this | Promise<this> {
    const page = AssertableInertia.fromTestResponse(this)
    const result = callback?.(page)
    if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') return Promise.resolve(result).then(() => this)
    return this
  }

  /** The Inertia page object of this response. */
  inertiaPage(): InertiaPage {
    return inertiaPageOf(this)
  }

  /** The page props, or one prop by dot path. */
  inertiaProps<T = unknown>(key?: string): T {
    return Arr.get<T>(inertiaPageOf(this).props, key)
  }

  /** Inertia flash data waiting in the session for the next page (after a redirect). */
  assertInertiaFlash(key: string, ...expected: [] | [unknown]): this {
    AssertableInertia.assertFlashHas(this.session().get<Record<string, unknown>>('inertia.flash_data', {}), key, ...expected)
    return this
  }

  assertInertiaFlashMissing(key: string): this {
    AssertableInertia.assertFlashMissing(this.session().get<Record<string, unknown>>('inertia.flash_data', {}), key)
    return this
  }

  /** The response JSON equals `data` exactly (object key order is ignored). */
  assertExactJson(data: unknown): this {
    const actual = this.json()
    assert(equals(actual, data), 'Failed asserting that the response JSON matches exactly.', { actual, expected: data })
    return this
  }

  /** The value at `path` equals `expected` (strictly), or passes the predicate. */
  assertJsonPath(path: string, expected: unknown): this {
    assert(Arr.has(this.json(), path), `Failed asserting that the JSON has the path [${path}].`, { actual: this.json() })
    const actual = this.json(path)
    if (typeof expected === 'function') {
      assert((expected as (value: unknown) => unknown)(actual) === true, `Failed asserting that the value at [${path}] passes the given check (got ${format(actual)}).`)
    } else {
      assert(equals(actual, expected), `Failed asserting that the value at [${path}] equals ${format(expected)} (got ${format(actual)}).`, { actual, expected })
    }
    return this
  }

  assertJsonMissingPath(path: string): this {
    assert(!Arr.has(this.json(), path), `Failed asserting that the JSON does not have the path [${path}].`)
    return this
  }

  /** Each key/value pair appears somewhere in the JSON (Laravel's assertJsonFragment). */
  assertJsonFragment(data: Record<string, unknown>): this {
    const actual = this.json()
    for (const [key, value] of Object.entries(data)) {
      assert(containsPair(actual, key, value), `Unable to find JSON fragment ${format({ [key]: value })} in the response.`, { actual, expected: data })
    }
    return this
  }

  /** Passes when at least one pair of `data` is absent (Laravel's assertJsonMissing). */
  assertJsonMissing(data: Record<string, unknown>): this {
    const actual = this.json()
    const allPresent = Object.entries(data).every(([key, value]) => containsPair(actual, key, value))
    assert(!allPresent, `Found unexpected JSON fragment ${format(data)} in the response.`, { actual })
    return this
  }

  /** `['id', { author: ['name'] }]`, `{ data: { '*': ['id'] } }`; without a structure, just checks it's JSON. */
  assertJsonStructure(structure?: JsonStructure): this {
    const data = this.json()
    if (structure !== undefined) assertStructure(structure, data)
    return this
  }

  /** The JSON (or the value at `key`) has `count` elements. */
  assertJsonCount(count: number, key?: string): this {
    const value = this.json(key)
    const actual = Array.isArray(value) ? value.length : typeof value === 'object' && value !== null ? Object.keys(value).length : -1
    assert(actual === count, `Failed to assert that the response ${key === undefined ? '' : `[${key}] `}count matched the expected ${count} (got ${actual}).`, { actual, expected: count })
    return this
  }

  /** assertRedirect() to the URL of a named route (resolved with the app's UrlGenerator). */
  assertRedirectToRoute(name: string, parameters?: unknown): this {
    const app = this.context.app
    assert(app !== undefined && app.bound(UrlGenerator), 'assertRedirectToRoute() needs an application with a UrlGenerator (the Routing component).')
    return this.assertRedirect(app.make(UrlGenerator).route(name, parameters))
  }

  // Validation --------------------------------------------------------------------------------------------

  /** The JSON body has validation errors for these keys (and messages containing these fragments). */
  assertJsonValidationErrors(errors: ExpectedErrors, responseKey = 'errors'): this {
    const actual = this.json<unknown>(responseKey)
    assert(typeof actual === 'object' && actual !== null, `Failed to find validation errors in the response under [${responseKey}].\n\n${this.excerpt()}`)
    this.assertErrorsContain(actual as ErrorMessages, errors, 'response')
    return this
  }

  /** No validation errors in the JSON (or none for these keys). */
  assertJsonMissingValidationErrors(keys?: string | string[], responseKey = 'errors'): this {
    if (this.content === '') return this
    const errors = Arr.get<ErrorMessages | undefined>(this.json(), responseKey)
    if (errors === undefined || errors === null) return this
    const unexpected = keys === undefined ? Object.keys(errors) : [keys].flat().filter((key) => Object.hasOwn(errors, key))
    assert(unexpected.length === 0, `Found unexpected validation error(s) for [${unexpected.join(', ')}]: ${format(errors)}`)
    return this
  }

  /** No validation errors: JSON responses are checked in the body, others in the session. */
  assertValid(keys?: string | string[], errorBag = 'default', responseKey = 'errors'): this {
    if (this.isJson()) return this.assertJsonMissingValidationErrors(keys, responseKey)
    if (this.context.session?.has('errors') !== true) return this
    return keys === undefined ? this.assertSessionDoesntHaveErrors([], undefined, errorBag) : this.assertSessionDoesntHaveErrors(keys, undefined, errorBag)
  }

  /** Validation errors for these keys (message fragments match with "contains"): JSON body or session. */
  assertInvalid(errors: ExpectedErrors, errorBag = 'default', responseKey = 'errors'): this {
    if (this.isJson()) return this.assertJsonValidationErrors(errors, responseKey)
    this.assertSessionHas('errors')
    this.assertErrorsContain(this.sessionErrors(errorBag), errors, 'session')
    return this
  }

  // Session -----------------------------------------------------------------------------------------------

  /** The request's session after the response (flashed data is still there). */
  session(): Session {
    const session = this.context.session
    assert(session !== undefined, 'The response has no session: is the Session component registered?')
    return session
  }

  /** A key (with an optional value or predicate), several keys, or a { key: value } record. */
  assertSessionHas(key: string | string[] | Record<string, unknown>, value?: unknown): this {
    if (Array.isArray(key)) {
      for (const k of key) this.assertSessionHas(k)
      return this
    }
    if (typeof key === 'object') return this.assertSessionHasAll(key)
    const session = this.session()
    if (value === undefined) {
      assert(session.has(key), `Session is missing expected key [${key}].`)
    } else if (typeof value === 'function') {
      assert((value as (v: unknown) => unknown)(session.get(key)) === true, `Session value for [${key}] does not pass the given check.`)
    } else {
      assert(equals(session.get(key), value), `Session value for [${key}] does not match.`, { actual: session.get(key), expected: value })
    }
    return this
  }

  assertSessionHasAll(bindings: Record<string, unknown>): this {
    for (const [key, value] of Object.entries(bindings)) this.assertSessionHas(key, value)
    return this
  }

  assertSessionMissing(key: string | string[], value?: unknown): this {
    const session = this.session()
    for (const k of [key].flat()) {
      if (value === undefined) assert(!session.has(k), `Session has unexpected key [${k}].`)
      else assert(!equals(session.get(k), value), `Session has unexpected value for [${k}].`)
    }
    return this
  }

  /** Old input flashed with the redirect (withInput()). */
  assertSessionHasInput(key: string | string[] | Record<string, unknown>, value?: unknown): this {
    const session = this.session()
    const entries: Array<[string, unknown]> =
      typeof key === 'string' ? [[key, value]] : Array.isArray(key) ? key.map((k) => [k, undefined]) : Object.entries(key)
    for (const [k, expected] of entries) {
      const actual = session.getOldInput<unknown>(k)
      assert(actual !== undefined, `Session is missing expected key [${k}] in the old input.`)
      if (expected !== undefined) assert(equals(actual, expected), `Old input [${k}] does not match.`, { actual, expected })
    }
    return this
  }

  /**
   * The session has errors in `errorBag`: any at all, these keys, or these exact messages (Laravel's rules).
   * `format` is a ':message' template applied to the actual messages first.
   */
  assertSessionHasErrors(keys: ExpectedErrors = [], format?: string, errorBag = 'default'): this {
    this.assertSessionHas('errors')
    const errors = this.formatted(this.sessionErrors(errorBag), format)
    const expected = typeof keys === 'string' ? [keys] : keys
    if (Array.isArray(expected) && expected.length === 0) {
      assert(Object.keys(errors).length > 0, `Session has no errors in the [${errorBag}] bag.`)
      return this
    }
    for (const [key, messages] of normalizeExpected(expected)) {
      assert(Object.hasOwn(errors, key), `Session missing error: ${key}`, { actual: errors })
      for (const message of messages) {
        assert(errors[key]!.includes(message), `Session error for [${key}] does not include ${format === undefined ? '' : 'the formatted '}message ${JSON.stringify(message)}.`, { actual: errors[key], expected: message })
      }
    }
    return this
  }

  assertSessionHasErrorsIn(errorBag: string, keys: ExpectedErrors = [], format?: string): this {
    return this.assertSessionHasErrors(keys, format, errorBag)
  }

  /** No errors in any bag. */
  assertSessionHasNoErrors(): this {
    const bags = this.context.session?.get<Record<string, ErrorMessages> | undefined>('errors')
    const found = Object.fromEntries(Object.entries(bags ?? {}).filter(([, messages]) => Object.keys(messages ?? {}).length > 0))
    assert(Object.keys(found).length === 0, `Session has unexpected errors: \n\n${JSON.stringify(found, null, 2)}`, { actual: found, expected: {} })
    return this
  }

  /** No errors in the bag (or none for these keys). */
  assertSessionDoesntHaveErrors(keys: string | string[] = [], format?: string, errorBag = 'default'): this {
    const errors = this.formatted(this.sessionErrors(errorBag), format)
    const list = [keys].flat()
    if (list.length === 0) {
      assert(Object.keys(errors).length === 0, `Session has unexpected errors: \n\n${JSON.stringify(errors, null, 2)}`, { actual: errors, expected: {} })
      return this
    }
    for (const key of list) assert(!Object.hasOwn(errors, key), `Session has unexpected error: ${key}`, { actual: errors[key] })
    return this
  }

  // Cookies -----------------------------------------------------------------------------------------------

  /** A cookie the response sets (the last Set-Cookie with that name). */
  getCookie(name: string): ResponseCookie | undefined {
    return responseCookies(this.baseResponse).findLast((cookie) => cookie.name === name)
  }

  /** The cookie is set; with `value`, its (decrypted, unless `encrypted` is false) value matches. */
  assertCookie(name: string, value?: string, encrypted = true): this {
    const cookie = this.getCookie(name)
    assert(cookie !== undefined, `Cookie [${name}] not present on response.`)
    if (value === undefined) return this
    const actual = encrypted ? this.decrypted(cookie) : cookie.value
    assert(actual === value, `Cookie [${name}] was found, but value [${actual}] does not match [${value}].`, { actual, expected: value })
    return this
  }

  assertPlainCookie(name: string, value?: string): this {
    return this.assertCookie(name, value, false)
  }

  assertCookieExpired(name: string): this {
    const cookie = this.getCookie(name)
    assert(cookie !== undefined, `Cookie [${name}] not present on response.`)
    assert(isExpired(cookie), `Cookie [${name}] is not expired.`)
    return this
  }

  assertCookieNotExpired(name: string): this {
    const cookie = this.getCookie(name)
    assert(cookie !== undefined, `Cookie [${name}] not present on response.`)
    assert(!isExpired(cookie), `Cookie [${name}] is expired.`)
    return this
  }

  assertCookieMissing(name: string): this {
    assert(this.getCookie(name) === undefined, `Cookie [${name}] is present on response.`)
    return this
  }

  // Views -------------------------------------------------------------------------------------------------

  /**
   * The view the route returned. A request can make other views too (a mailable's, an error page), so this is the
   * last view whose rendered HTML is the response body, else the last view made.
   */
  get original(): View | undefined {
    const views = this.context.views ?? []
    return views.findLast((view) => renderedHtml(view) === this.content) ?? views.at(-1)
  }

  assertViewIs(name: string): this {
    const view = this.ensureView()
    assert(view.name === name, `Failed asserting that the response view [${view.name}] is [${name}].`, { actual: view.name, expected: name })
    return this
  }

  /** The view received `key` (dot paths allowed), optionally with this value or passing this predicate. */
  assertViewHas(key: string | string[] | Record<string, unknown>, value?: unknown): this {
    if (typeof key !== 'string') return this.assertViewHasAll(key)
    const data = this.viewDataOf(this.ensureView())
    assert(Arr.has(data, key), `Failed asserting that the view has key [${key}].`, { actual: Object.keys(data) })
    const actual = Arr.get(data, key)
    if (typeof value === 'function') assert((value as (v: unknown) => unknown)(actual) === true, `View data [${key}] does not pass the given check.`)
    else if (value !== undefined) assert(equals(actual, value), `View data [${key}] does not match the expected value.`, { actual, expected: value })
    return this
  }

  assertViewHasAll(bindings: string[] | Record<string, unknown>): this {
    if (Array.isArray(bindings)) for (const key of bindings) this.assertViewHas(key)
    else for (const [key, value] of Object.entries(bindings)) this.assertViewHas(key, value)
    return this
  }

  assertViewMissing(key: string): this {
    assert(!Arr.has(this.viewDataOf(this.ensureView()), key), `Failed asserting that the view does not have key [${key}].`)
    return this
  }

  /** The data the view received (dot path), or all of it. */
  viewData<T = unknown>(key?: string): T {
    return Arr.get<T>(this.viewDataOf(this.ensureView()), key)
  }

  // Internals ---------------------------------------------------------------------------------------------

  protected absolute(url: string): string {
    try {
      return new URL(url, this.context.request?.url ?? 'http://localhost').href
    } catch {
      return url
    }
  }

  protected excerpt(text: string = this.content): string {
    const limit = 2000
    return text.length > limit ? `${text.slice(0, limit)}…` : text
  }

  /** Adds the rendered exception (or the body) to a status failure, like Laravel does. */
  protected statusMessage(message: string): string {
    const error = this.context.exception
    if (error instanceof Error) return `${message}\n\nThe following exception occurred during the request:\n\n${error.stack ?? error.message}`
    return this.content === '' ? message : `${message}\n\n${this.excerpt()}`
  }

  protected isJson(): boolean {
    return (this.headers.get('Content-Type') ?? '').includes('json')
  }

  protected sessionErrors(errorBag: string): ErrorMessages {
    const bags = this.context.session?.get<Record<string, ErrorMessages> | undefined>('errors')
    return bags?.[errorBag] ?? {}
  }

  private formatted(errors: ErrorMessages, template?: string): ErrorMessages {
    if (template === undefined) return errors
    return Object.fromEntries(Object.entries(errors).map(([key, messages]) => [key, messages.map((m) => template.replaceAll(':message', m))]))
  }

  /** Laravel's assertInvalid/assertJsonValidationErrors: each key present; each expected fragment contained in a message. */
  private assertErrorsContain(errors: ErrorMessages, expected: ExpectedErrors, where: string): void {
    for (const [key, fragments] of normalizeExpected(expected)) {
      assert(Object.hasOwn(errors, key), `Failed to find a validation error in the ${where} for key: [${key}]`, { actual: errors })
      const messages = [errors[key]].flat() as string[]
      for (const fragment of fragments) {
        assert(messages.some((message) => message.includes(fragment)), `Failed to find a validation error for key and message: [${key}] => [${fragment}]`, { actual: messages, expected: fragment })
      }
    }
  }

  private ensureView(): View {
    const view = this.original
    assert(view !== undefined, 'The response is not a view.')
    return view
  }

  private viewDataOf(view: View): Record<string, unknown> {
    const source = view as View & { gatherData?(): Record<string, unknown>; getData?(): Record<string, unknown> }
    return source.gatherData?.() ?? source.getData?.() ?? {}
  }

  private decrypted(cookie: ResponseCookie): string | undefined {
    const app = this.context.app
    if (app === undefined || !app.bound(Encrypter)) return cookie.value
    return decryptCookie(app.make(Encrypter), cookie.name, cookie.value)
  }

  private needles(value: string | string[], escape: boolean): string[] {
    return [value].flat().map((needle) => (escape ? escapeHtml(needle) : needle))
  }

  private inOrder(haystack: string, needles: string[]): this {
    let position = 0
    for (const needle of needles) {
      const found = haystack.indexOf(needle, position)
      if (found === -1) fail(`Failed asserting that the response contains ${format(needles)} in that order (missing or out of order: [${needle}]).`)
      position = found + needle.length
    }
    return this
  }
}

function normalizeExpected(expected: ExpectedErrors): Array<[string, string[]]> {
  if (typeof expected === 'string') return [[expected, []]]
  if (Array.isArray(expected)) return expected.map((key) => [key, []])
  return Object.entries(expected).map(([key, messages]) => [key, [messages].flat()])
}

/** The HTML of the view's last render(), or undefined when it was never rendered (toHtml() throws then). */
function renderedHtml(view: View): string | undefined {
  try {
    return view.toHtml()
  } catch {
    return undefined
  }
}
