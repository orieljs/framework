import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ConfigRepository, type Application, type InertiaPage } from '@orieljs/contracts'
import { Arr } from '@orieljs/support'
import { assert, equals, fail } from '../assert'
import type { TestResponse } from '../TestResponse'
import { AssertableJson } from './AssertableJson'

/** The page object of a response: the JSON body of an Inertia visit, or the page script of a first visit. */
export function inertiaPageOf(response: TestResponse): InertiaPage {
  let page: unknown
  try {
    if (response.headers.has('X-Inertia')) page = JSON.parse(response.content)
    else {
      const match = /<script data-page="[^"]*" type="application\/json">([\s\S]*?)<\/script>/.exec(response.content)
      page = match === null ? undefined : JSON.parse(match[1]!)
    }
  } catch {
    page = undefined
  }
  const valid =
    typeof page === 'object' && page !== null && ['component', 'props', 'url', 'version'].every((key) => Object.hasOwn(page as object, key))
  if (!valid) fail('Not a valid Inertia response.')
  return page as InertiaPage
}

/** Inertia's AssertableInertia: AssertableJson over the page props, plus the page component, url, version and flash. */
export class AssertableInertia extends AssertableJson {
  #page: InertiaPage | undefined
  #response: TestResponse | undefined

  static fromTestResponse(response: TestResponse): AssertableInertia {
    const page = inertiaPageOf(response)
    const instance = new AssertableInertia(page.props)
    instance.#page = page
    instance.#response = response
    return instance
  }

  /** Scopes are plain AssertableJson: the page-level methods only make sense at the root. */
  protected override newScope(props: unknown, path: string): AssertableJson {
    return new AssertableJson(props, path)
  }

  get page(): InertiaPage {
    if (this.#page === undefined) fail('This assertion is only available on the page root.')
    return this.#page
  }

  /** The component name; the page file must exist unless `shouldExist` is false (inertia.testing.ensure_pages_exist). */
  component(value?: string, shouldExist?: boolean): this {
    const actual = this.page.component
    assert(actual === value, 'Unexpected Inertia page component.', { actual, expected: value })
    const app = this.#app()
    const config = app?.bound(ConfigRepository) ? app.make(ConfigRepository) : undefined
    if (shouldExist === true || (shouldExist === undefined && config?.get<boolean>('inertia.testing.ensure_pages_exist', true) !== false)) {
      const paths = config?.get<string[]>('inertia.pages.paths', []) ?? []
      const extensions = config?.get<string[]>('inertia.pages.extensions', []) ?? []
      const exists = paths.some((path) => extensions.some((extension) => existsSync(join(path, `${value}.${extension}`))))
      if (!exists) fail(`Inertia page component file [${value}] does not exist.`)
    }
    return this
  }

  url(value: string): this {
    assert(this.page.url === value, 'Unexpected Inertia page url.', { actual: this.page.url, expected: value })
    return this
  }

  version(value: string): this {
    assert(this.page.version === value, 'Unexpected Inertia asset version.', { actual: this.page.version, expected: value })
    return this
  }

  /** The flash data has `key` (dot paths allowed), equal to `expected` when given. */
  hasFlash(key: string, ...expected: [] | [unknown]): this {
    AssertableInertia.assertFlashHas(this.page.flash ?? {}, key, ...expected)
    return this
  }

  missingFlash(key: string): this {
    AssertableInertia.assertFlashMissing(this.page.flash ?? {}, key)
    return this
  }

  static assertFlashHas(flash: Record<string, unknown>, key: string, ...expected: [] | [unknown]): void {
    assert(Arr.has(flash, key), `Inertia Flash Data is missing key [${key}].`)
    if (expected.length > 0) {
      const actual = Arr.get(flash, key)
      assert(equals(actual, expected[0]), `Inertia Flash Data [${key}] does not match expected value.`, { actual, expected: expected[0] })
    }
  }

  static assertFlashMissing(flash: Record<string, unknown>, key: string): void {
    assert(!Arr.has(flash, key), `Inertia Flash Data has unexpected key [${key}].`)
  }

  /**
   * Requests the page again as a partial reload (only/except) and checks it is the same page. Uses the test's
   * HTTP client, so the session and cookies carry over.
   */
  async reload(callback?: (page: AssertableInertia) => unknown, only?: string | string[], except?: string | string[]): Promise<this> {
    const client = this.#response?.context.client
    if (client === undefined) fail('reload() needs a response from the test HTTP client.')
    const headers: Record<string, string> = {
      'X-Inertia': 'true',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Inertia-Version': this.page.version,
    }
    const onlyList = only === undefined ? undefined : [only].flat().join(',')
    const exceptList = except === undefined ? undefined : [except].flat().join(',')
    if (onlyList !== undefined || exceptList !== undefined) headers['X-Inertia-Partial-Component'] = this.page.component
    if (onlyList !== undefined) headers['X-Inertia-Partial-Data'] = onlyList
    if (exceptList !== undefined) headers['X-Inertia-Partial-Except'] = exceptList
    const response = await client.request('GET', this.page.url, { headers })
    const reloaded = AssertableInertia.fromTestResponse(response)
    reloaded.component(this.page.component, false).url(this.page.url).version(this.page.version)
    await callback?.(reloaded)
    return this
  }

  reloadOnly(only: string | string[], callback?: (page: AssertableInertia) => unknown): Promise<this> {
    return this.reload(
      async (page) => {
        page.hasAll(typeof only === 'string' ? only.split(',') : only)
        await callback?.(page)
      },
      only,
    )
  }

  reloadExcept(except: string | string[], callback?: (page: AssertableInertia) => unknown): Promise<this> {
    return this.reload(
      async (page) => {
        page.missingAll(typeof except === 'string' ? except.split(',') : except)
        await callback?.(page)
      },
      undefined,
      except,
    )
  }

  /** Loads the deferred props of every group (or the given groups) in one partial reload. */
  loadDeferredProps(groupsOrCallback: string | string[] | ((page: AssertableInertia) => unknown), callback?: (page: AssertableInertia) => unknown): Promise<this> {
    const deferred = this.page.deferredProps ?? {}
    const groups = typeof groupsOrCallback === 'function' ? Object.keys(deferred) : [groupsOrCallback].flat()
    const props = groups.flatMap((group) => deferred[group] ?? [])
    return this.reloadOnly(props.join(','), typeof groupsOrCallback === 'function' ? groupsOrCallback : callback)
  }

  override toArray(): Record<string, unknown> {
    return {
      component: this.page.component,
      props: this.prop(),
      url: this.page.url,
      version: this.page.version,
      flash: this.page.flash ?? {},
      ...(this.page.encryptHistory === true ? { encryptHistory: true } : {}),
      ...(this.page.clearHistory === true ? { clearHistory: true } : {}),
    }
  }

  #app(): Application | undefined {
    return this.#response?.context.app
  }
}
