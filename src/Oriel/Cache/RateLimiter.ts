import type { CacheRepository, RateLimiter, RateLimiterCallback } from '@orieljs/contracts'

const now = (): number => Math.floor(Date.now() / 1000)

/**
 * Laravel's Illuminate\Cache\RateLimiter over a cache store: `<key>` holds the hit count and `<key>:timer` the unix
 * time the window ends, both expiring with the window. The store is resolved on every call, so a store swapped in
 * a test (or config changed at run time) is the one used.
 */
export class CacheRateLimiter implements RateLimiter {
  readonly #limiters = new Map<string, RateLimiterCallback>()

  constructor(private readonly store: () => CacheRepository) {}

  /** Laravel's RateLimiter::for(): names a limiter that `throttle:<name>` uses. */
  for(name: string, callback: RateLimiterCallback): void {
    this.#limiters.set(name, callback)
  }

  limiter(name: string): RateLimiterCallback | undefined {
    return this.#limiters.get(name)
  }

  /**
   * Laravel's attempt(): false when `key` is out of attempts; else the callback's result (true for nothing), and a hit.
   * It counts before it runs the callback, so attempts made at the same moment can't pass the limit together: a hit
   * over the limit, or one whose callback throws, is taken back. Inside the callback, attempts() includes it.
   */
  async attempt<T>(key: string, maxAttempts: number, callback: () => T | Promise<T>, decaySeconds = 60): Promise<T | boolean> {
    if (await this.tooManyAttempts(key, maxAttempts)) return false
    if ((await this.hit(key, decaySeconds)) > maxAttempts) {
      await this.decrement(key, decaySeconds)
      return false
    }
    let result: T
    try {
      result = await callback()
    } catch (error) {
      await this.decrement(key, decaySeconds)
      throw error
    }
    return result === undefined || result === null ? true : result
  }

  async tooManyAttempts(key: string, maxAttempts: number): Promise<boolean> {
    const clean = this.cleanKey(key)
    if ((await this.#attempts(clean)) >= maxAttempts) {
      if (await this.store().has(`${clean}:timer`)) return true
      await this.store().forget(clean)
    }
    return false
  }

  async hit(key: string, decaySeconds = 60): Promise<number> {
    const clean = this.cleanKey(key)
    const cache = this.store()
    await cache.add(`${clean}:timer`, now() + decaySeconds, decaySeconds)
    // The first count is added as 1, so an increment() that returns 1 can only follow a count that vanished.
    if (await cache.add(clean, 1, decaySeconds)) return 1
    const hits = await cache.increment(clean)
    // The count vanished between add() and increment() (expired, or cleared), and increment() stored it with no
    // expiry: give it the rest of the timer's window. touch() leaves the count alone, so hits made at the same moment
    // all stay counted (a put() of 1 would wipe them).
    if (hits === 1) await cache.touch(clean, await this.#secondsLeft(clean, decaySeconds))
    return hits
  }

  /**
   * Takes back `amount` hits, as Laravel's decrement(). Returns the hit count. One below 0 lasts as long as the key's
   * window; when the window has ended (an attempt taken back too late), nothing is kept, so the next one starts at 0.
   */
  async decrement(key: string, decaySeconds = 60, amount = 1): Promise<number> {
    const clean = this.cleanKey(key)
    const cache = this.store()
    const hits = await cache.decrement(clean, amount)
    if (hits >= 0) return hits
    // The count may have vanished, and decrement() stored this one with no expiry.
    if (await cache.has(`${clean}:timer`)) {
      await cache.touch(clean, await this.#secondsLeft(clean, decaySeconds))
      return hits
    }
    await cache.forget(clean)
    return 0
  }

  attempts(key: string): Promise<number> {
    return this.#attempts(this.cleanKey(key))
  }

  async remaining(key: string, maxAttempts: number): Promise<number> {
    return Math.max(0, maxAttempts - (await this.#attempts(this.cleanKey(key))))
  }

  async availableIn(key: string): Promise<number> {
    const timer = await this.store().get<number>(`${this.cleanKey(key)}:timer`)
    return timer === undefined ? 0 : Math.max(0, Number(timer) - now())
  }

  async clear(key: string): Promise<void> {
    const clean = this.cleanKey(key)
    await this.store().forget(clean)
    await this.store().forget(`${clean}:timer`)
  }

  /** Laravel's cleanRateLimiterKey(): accented letters become their plain letter ('zoë' and 'zoe' share a key). */
  protected cleanKey(key: string): string {
    return key.normalize('NFKD').replace(/[̀-ͯ]/g, '')
  }

  async #attempts(clean: string): Promise<number> {
    return Number((await this.store().get<number>(clean)) ?? 0)
  }

  /** What is left of the key's window, by its timer: at least a second; the whole decay when the timer is gone too. */
  async #secondsLeft(clean: string, decaySeconds: number): Promise<number> {
    const timer = await this.store().get<number>(`${clean}:timer`)
    return timer === undefined ? decaySeconds : Math.max(1, Number(timer) - now())
  }
}
