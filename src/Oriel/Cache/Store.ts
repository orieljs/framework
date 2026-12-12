/**
 * The low-level storage primitive each driver implements. `Repository` builds the full CacheRepository API
 * (many/has/missing/pull/remember/rememberForever/lock/tags) on top of these primitives — the same split as
 * Laravel's `Illuminate\Contracts\Cache\Store` + `Illuminate\Cache\Repository`.
 */
export interface Store {
  /** undefined when the key is missing or expired. */
  get(key: string): Promise<unknown>
  /** Only returns entries for keys that are present and unexpired. */
  many(keys: string[]): Promise<Record<string, unknown>>
  /** seconds is always a positive, finite number: Repository handles undefined (forever) and <= 0 (forget) itself. */
  put(key: string, value: unknown, seconds: number): Promise<boolean>
  putForever(key: string, value: unknown): Promise<boolean>
  /** Atomic: stores only if the key is missing or expired. undefined seconds means forever. */
  add(key: string, value: unknown, seconds?: number): Promise<boolean>
  /** A missing key behaves as if it held 0: increment creates it at `by`, stored forever. An existing TTL is preserved. */
  increment(key: string, by: number): Promise<number>
  decrement(key: string, by: number): Promise<number>
  /** The expiry set to `seconds` (positive, finite) from now, the value untouched; false when missing or expired. */
  touch(key: string, seconds: number): Promise<boolean>
  forget(key: string): Promise<boolean>
  flush(): Promise<boolean>
}
