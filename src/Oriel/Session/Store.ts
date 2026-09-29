import type { Encrypter, Session, SessionHandler } from '@orieljs/contracts'
import { Arr, Str } from '@orieljs/support'

type Attributes = Record<string, unknown>

const unique = (values: string[]): string[] => [...new Set(values)]

/**
 * Laravel's Illuminate\Session\Store (and EncryptedStore when an Encrypter is given).
 * Attributes use dot notation, so 'url.intended' is stored as { url: { intended } }.
 * The payload is JSON: Dates become strings and class instances become plain objects.
 */
export class Store implements Session {
  #id = ''
  #name: string
  #attributes: Attributes = {}
  #started = false
  readonly #handler: SessionHandler
  readonly #encrypter: Encrypter | undefined

  constructor(name: string, handler: SessionHandler, id?: string, encrypter?: Encrypter) {
    this.#name = name
    this.#handler = handler
    this.#encrypter = encrypter
    this.setId(id)
  }

  /** Loads the session from the handler and makes sure it has a CSRF token. */
  async start(): Promise<void> {
    this.#attributes = { ...this.#attributes, ...(await this.#readFromHandler()) }
    if (!this.has('_token')) this.regenerateToken()
    this.#started = true
  }

  /** Ages the flash data and writes the session through the handler. */
  async save(): Promise<void> {
    this.ageFlashData()
    const payload = JSON.stringify(this.#attributes)
    await this.#handler.write(this.getId(), this.#encrypter === undefined ? payload : this.#encrypter.encrypt(payload, false))
    this.#started = false
  }

  /** Forgets last request's flash data and marks this request's flash data as old. */
  ageFlashData(): void {
    this.forget(...this.get<string[]>('_flash.old', []))
    this.put('_flash.old', this.get<string[]>('_flash.new', []))
    this.put('_flash.new', [])
  }

  all(): Attributes {
    return { ...this.#attributes }
  }

  only(keys: string[]): Attributes {
    return Arr.only(this.#attributes, keys)
  }

  except(keys: string[]): Attributes {
    return Arr.except(this.#attributes, keys)
  }

  /** Whether the key is present, even with a null value. */
  exists(...keys: string[]): boolean {
    return keys.every((key) => Arr.has(this.#attributes, key))
  }

  missing(...keys: string[]): boolean {
    return !this.exists(...keys)
  }

  /** Whether the key is present and not null/undefined. */
  has(key: string): boolean {
    const value = this.get<unknown>(key)
    return value !== undefined && value !== null
  }

  get<T = unknown>(key: string, defaultValue?: T): T {
    return Arr.get(this.#attributes, key, defaultValue)
  }

  pull<T = unknown>(key: string, defaultValue?: T): T {
    const value = this.get(key, defaultValue)
    this.forget(key)
    return value
  }

  put(key: string | Attributes, value?: unknown): void {
    const values = typeof key === 'string' ? { [key]: value } : key
    for (const [name, item] of Object.entries(values)) Arr.set(this.#attributes, name, item)
  }

  push(key: string, value: unknown): void {
    const list = this.get<unknown>(key, [])
    this.put(key, [...(Array.isArray(list) ? list : [list]), value])
  }

  increment(key: string, amount = 1): number {
    const value = Number(this.get(key, 0)) + amount
    this.put(key, value)
    return value
  }

  decrement(key: string, amount = 1): number {
    return this.increment(key, -amount)
  }

  forget(...keys: string[]): void {
    for (const key of keys) Arr.forget(this.#attributes, key)
  }

  /** Removes a key and returns its value. */
  remove<T = unknown>(key: string): T {
    return this.pull<T>(key)
  }

  flush(): void {
    this.#attributes = {}
  }

  /** Available on this request and the next one. */
  flash(key: string, value: unknown = true): void {
    this.put(key, value)
    this.push('_flash.new', key)
    this.#removeFromOldFlashData([key])
  }

  /** Available on this request only. */
  now(key: string, value: unknown): void {
    this.put(key, value)
    this.push('_flash.old', key)
  }

  /** Keeps all of last request's flash data for one more request. */
  reflash(): void {
    this.#mergeNewFlashes(this.get<string[]>('_flash.old', []))
    this.put('_flash.old', [])
  }

  /** Keeps some of last request's flash data for one more request. */
  keep(...keys: string[]): void {
    this.#mergeNewFlashes(keys)
    this.#removeFromOldFlashData(keys)
  }

  flashInput(input: Attributes): void {
    this.flash('_old_input', input)
  }

  hasOldInput(key?: string): boolean {
    const old = this.getOldInput<unknown>(key)
    return key === undefined ? typeof old === 'object' && old !== null && Object.keys(old).length > 0 : old !== undefined && old !== null
  }

  getOldInput<T = unknown>(key?: string, defaultValue?: T): T {
    return Arr.get(this.get<Attributes>('_old_input', {}), key, defaultValue)
  }

  token(): string {
    return this.get<string>('_token')
  }

  regenerateToken(): void {
    this.put('_token', Str.random(40))
  }

  /** New session id and CSRF token. With destroy, the old record is deleted. */
  async regenerate(destroy = false): Promise<void> {
    await this.migrate(destroy)
    this.regenerateToken()
  }

  /** New session id, keeping the data (and the CSRF token). With destroy, the old record is deleted. */
  async migrate(destroy = false): Promise<void> {
    if (destroy) await this.#handler.destroy(this.getId())
    ;(this.#handler as { setExists?(exists: boolean): void }).setExists?.(false)
    this.setId(this.#generateSessionId())
  }

  /** Flushes the data and migrates to a new id, destroying the old record. */
  async invalidate(): Promise<void> {
    this.flush()
    await this.migrate(true)
  }

  previousUrl(): string | undefined {
    return this.get<string | undefined>('_previous.url')
  }

  setPreviousUrl(url: string): void {
    this.put('_previous.url', url)
  }

  isStarted(): boolean {
    return this.#started
  }

  getName(): string {
    return this.#name
  }

  setName(name: string): void {
    this.#name = name
  }

  getId(): string {
    return this.#id
  }

  /** Invalid ids (anything but 40 alphanumerics) are replaced by a fresh one, so ids from cookies can't be forged. */
  setId(id: string | undefined | null): void {
    this.#id = this.isValidId(id) ? id : this.#generateSessionId()
  }

  isValidId(id: unknown): id is string {
    return typeof id === 'string' && /^[a-zA-Z0-9]{40}$/.test(id)
  }

  getHandler(): SessionHandler {
    return this.#handler
  }

  #generateSessionId(): string {
    return Str.random(40)
  }

  async #readFromHandler(): Promise<Attributes> {
    let data = await this.#handler.read(this.getId())
    if (data === '') return {}
    if (this.#encrypter !== undefined) {
      try {
        data = this.#encrypter.decrypt<string>(data, false)
      } catch {
        return {}
      }
    }
    try {
      const parsed: unknown = JSON.parse(data)
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Attributes) : {}
    } catch {
      return {}
    }
  }

  #mergeNewFlashes(keys: string[]): void {
    this.put('_flash.new', unique([...this.get<string[]>('_flash.new', []), ...keys]))
  }

  #removeFromOldFlashData(keys: string[]): void {
    this.put('_flash.old', this.get<string[]>('_flash.old', []).filter((key) => !keys.includes(key)))
  }
}
