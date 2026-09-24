import { token } from './Container'

/** The session of the current request (scoped). Loaded and saved by the StartSession middleware. */
export interface Session {
  getId(): string
  start(): Promise<void>
  save(): Promise<void>
  all(): Record<string, unknown>
  has(key: string): boolean
  get<T = unknown>(key: string, defaultValue?: T): T
  put(key: string | Record<string, unknown>, value?: unknown): void
  push(key: string, value: unknown): void
  pull<T = unknown>(key: string, defaultValue?: T): T
  forget(...keys: string[]): void
  flush(): void
  flash(key: string, value: unknown): void
  now(key: string, value: unknown): void
  reflash(): void
  keep(...keys: string[]): void
  getOldInput<T = unknown>(key?: string, defaultValue?: T): T
  flashInput(input: Record<string, unknown>): void
  token(): string
  regenerateToken(): void
  regenerate(destroy?: boolean): Promise<void>
  invalidate(): Promise<void>
  previousUrl(): string | undefined
  setPreviousUrl(url: string): void
}
export const Session = token<Session>('Session.Store')

/** Storage driver (file, cookie, database, redis). */
export interface SessionHandler {
  read(id: string): Promise<string>
  write(id: string, data: string): Promise<void>
  destroy(id: string): Promise<void>
  gc(maxLifetimeSeconds: number): Promise<void>
}
