import { token } from './Container'

export interface ConfigRepository {
  has(key: string): boolean
  /** Dot notation: get('database.connections.sqlite.database'). */
  get<T = unknown>(key: string, defaultValue?: T): T
  set(key: string, value: unknown): void
  set(values: Record<string, unknown>): void
  push(key: string, value: unknown): void
  all(): Record<string, unknown>
}
export const ConfigRepository = token<ConfigRepository>('Config.Repository')
