import { AuthFactory, token, type Authenticatable } from '@orieljs/contracts'
import { assert } from '../assert'
import { clonePlain } from '../environment'
import { HttpClient, type RequestData } from '../Http/HttpClient'
import type { TestResponse } from '../TestResponse'
import { InteractsWithApplication } from './InteractsWithApplication'

type Headers = Record<string, string>

/** Laravel's MakesHttpRequests: requests run in-process through the app's HttpKernel. State lasts for one test. */
export abstract class MakesHttpRequests extends InteractsWithApplication {
  private client: HttpClient | undefined

  /** The current test's HTTP client (created on first use). */
  protected get http(): HttpClient {
    return (this.client ??= this.createHttpClient())
  }

  protected createHttpClient(): HttpClient {
    return new HttpClient(this.app)
  }

  /** Live.test() runs in this test's request scope (Live reads the same token: no import between the packages). */
  override async setUp(): Promise<void> {
    await super.setUp()
    this.app.instance(token<<T>(run: () => Promise<T>) => Promise<T>>('Testing.RequestScope'), (run) => this.http.withinRequest(run))
  }

  override async tearDown(): Promise<void> {
    try {
      await super.tearDown()
    } finally {
      this.client = undefined
    }
  }

  withHeaders(headers: Headers): this {
    Object.assign(this.http.headers, headers)
    return this
  }

  withHeader(name: string, value: string): this {
    this.http.headers[name] = value
    return this
  }

  withToken(token: string, type = 'Bearer'): this {
    return this.withHeader('Authorization', `${type} ${token}`)
  }

  withBasicAuth(username: string, password: string): this {
    return this.withToken(Buffer.from(`${username}:${password}`).toString('base64'), 'Basic')
  }

  /** Removes the Authorization header, whatever case it was set with (header names are case-insensitive). */
  withoutToken(): this {
    for (const name of Object.keys(this.http.headers)) if (name.toLowerCase() === 'authorization') delete this.http.headers[name]
    return this
  }

  /** Cookies are encrypted the way EncryptCookies expects when the app has an Encrypter. */
  withCookies(cookies: Record<string, string>): this {
    for (const [name, value] of Object.entries(cookies)) this.http.cookies.set(name, { value, encrypt: true })
    return this
  }

  withCookie(name: string, value: string): this {
    return this.withCookies({ [name]: value })
  }

  withUnencryptedCookies(cookies: Record<string, string>): this {
    for (const [name, value] of Object.entries(cookies)) this.http.cookies.set(name, { value, encrypt: false })
    return this
  }

  withUnencryptedCookie(name: string, value: string): this {
    return this.withUnencryptedCookies({ [name]: value })
  }

  /** Follow redirects (always with GET, like Laravel) and return the final response. */
  followingRedirects(): this {
    this.http.followRedirects = true
    return this
  }

  /** Sets the Referer and the session's previous URL, so redirect()->back() goes there. */
  from(url: string): this {
    this.http.previousUrl = url
    return this.withHeader('Referer', url)
  }

  /** Puts data in the session for the following requests, over what the stored session holds (Laravel's withSession()). */
  withSession(data: Record<string, unknown>): this {
    const values = clonePlain(data)
    this.http.session = { ...this.http.session, ...values }
    this.http.sessionChanges.push((session) => session.put(clonePlain(values)))
    return this
  }

  /** Empties the session, the stored one included, so the next request starts with none (Laravel's flushSession()). */
  flushSession(): this {
    this.http.session = {}
    this.http.sessionChanges.splice(0, Infinity, (session) => session.flush())
    return this
  }

  /** Every following request is authenticated as `user` on `guard` (which also becomes the default guard). */
  actingAs(user: Authenticatable, guard?: string): this {
    this.http.users.set(guard, user)
    if (guard !== undefined) this.http.defaultGuard = guard
    return this
  }

  be(user: Authenticatable, guard?: string): this {
    return this.actingAs(user, guard)
  }

  /** Errors escape from the request instead of being rendered (Laravel's withoutExceptionHandling()). */
  withoutExceptionHandling(): this {
    this.http.handleExceptions = false
    return this
  }

  withExceptionHandling(): this {
    this.http.handleExceptions = true
    return this
  }

  /** The user is authenticated (after the requests so far: carried session and actingAs). */
  async assertAuthenticated(guard?: string): Promise<this> {
    assert(await this.isAuthenticated(guard), 'The user is not authenticated')
    return this
  }

  async assertGuest(guard?: string): Promise<this> {
    assert(!(await this.isAuthenticated(guard)), 'The user is authenticated')
    return this
  }

  /** Same identifier and class as `user`. */
  async assertAuthenticatedAs(user: Authenticatable, guard?: string): Promise<this> {
    const current = await this.http.inScope((scope) => scope.make(AuthFactory).guard(guard).user())
    assert(current !== undefined, 'The current user is not authenticated.')
    assert(
      current.constructor === user.constructor && current.getAuthIdentifier() === user.getAuthIdentifier(),
      `The currently authenticated user [${String(current.getAuthIdentifier())}] is not who was expected [${String(user.getAuthIdentifier())}].`,
    )
    return this
  }

  protected isAuthenticated(guard?: string): Promise<boolean> {
    return this.http.inScope((scope) => scope.make(AuthFactory).guard(guard).check())
  }

  get(uri: string, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('GET', uri, { headers })
  }

  getJson(uri: string, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('GET', uri, { headers, json: true })
  }

  post(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('POST', uri, { data, headers })
  }

  postJson(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('POST', uri, { data, headers, json: true })
  }

  put(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('PUT', uri, { data, headers })
  }

  putJson(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('PUT', uri, { data, headers, json: true })
  }

  patch(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('PATCH', uri, { data, headers })
  }

  patchJson(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('PATCH', uri, { data, headers, json: true })
  }

  delete(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('DELETE', uri, { data, headers })
  }

  deleteJson(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('DELETE', uri, { data, headers, json: true })
  }

  options(uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('OPTIONS', uri, { data, headers })
  }

  head(uri: string, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request('HEAD', uri, { headers })
  }

  /** A JSON request with any verb; GET/HEAD data goes into the query string. */
  json(method: string, uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request(method, uri, { data, headers, json: true })
  }

  /** Any verb with form data (Laravel's call()). */
  call(method: string, uri: string, data: RequestData = {}, headers: Headers = {}): Promise<TestResponse> {
    return this.http.request(method, uri, { data, headers })
  }
}
