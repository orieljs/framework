import type { Cookie, CookieJar, Session } from '@orieljs/contracts'

/** An in-memory Session with Laravel's flash semantics, for Http tests. */
export class MemorySession implements Session {
  data: Record<string, unknown> = {}
  flashed = new Set<string>()
  previous: string | undefined
  #token = 'test-token'

  getId() { return 'session-id' }
  async start() {}
  async save() {}
  all() { return { ...this.data } }
  has(key: string) { return this.data[key] !== undefined && this.data[key] !== null }
  only(keys: string[]) { return Object.fromEntries(keys.filter((key) => Object.hasOwn(this.data, key)).map((key) => [key, this.data[key]])) }
  except(keys: string[]) { return Object.fromEntries(Object.entries(this.data).filter(([key]) => !keys.includes(key))) }
  exists(...keys: string[]) { return keys.every((key) => Object.hasOwn(this.data, key)) }
  missing(...keys: string[]) { return !this.exists(...keys) }
  increment(key: string, amount = 1) {
    const value = Number(this.data[key] ?? 0) + amount
    this.data[key] = value
    return value
  }
  decrement(key: string, amount = 1) { return this.increment(key, -amount) }
  remove<T = unknown>(key: string): T { return this.pull<T>(key) }
  get<T = unknown>(key: string, defaultValue?: T): T {
    return (Object.hasOwn(this.data, key) ? this.data[key] : defaultValue) as T
  }
  put(key: string | Record<string, unknown>, value?: unknown) {
    if (typeof key === 'string') this.data[key] = value
    else Object.assign(this.data, key)
  }
  push(key: string, value: unknown) { this.data[key] = [...((this.data[key] as unknown[]) ?? []), value] }
  pull<T = unknown>(key: string, defaultValue?: T): T {
    const value = this.get(key, defaultValue)
    delete this.data[key]
    return value
  }
  forget(...keys: string[]) { for (const key of keys) delete this.data[key] }
  flush() { this.data = {} }
  flash(key: string, value: unknown = true) {
    this.data[key] = value
    this.flashed.add(key)
  }
  now(key: string, value: unknown) { this.data[key] = value }
  reflash() {}
  keep() {}
  getOldInput<T = unknown>(key?: string, defaultValue?: T): T {
    const old = (this.data._old_input ?? {}) as Record<string, unknown>
    return (key === undefined ? old : (old[key] ?? defaultValue)) as T
  }
  flashInput(input: Record<string, unknown>) { this.flash('_old_input', input) }
  token() { return this.#token }
  regenerateToken() { this.#token = 'regenerated' }
  async regenerate() {}
  async invalidate() { this.data = {} }
  previousUrl() { return this.previous }
  setPreviousUrl(url: string) { this.previous = url }
}

/** A CookieJar that only records what was queued. */
export class RecordingCookieJar implements CookieJar {
  readonly queue_: Cookie[] = []
  make(name: string, value: string, minutes = 0): Cookie {
    return { name, value, minutes, path: '/', secure: false, httpOnly: true, sameSite: 'lax' }
  }
  forever(name: string, value: string) { return this.make(name, value, 576000) }
  forget(name: string) { return this.make(name, '', -2628000) }
  queue(cookie: Cookie) { this.queue_.push(cookie) }
  queued() { return [...this.queue_] }
}
