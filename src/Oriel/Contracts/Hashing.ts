import { token } from './Container'

export interface Hasher {
  make(value: string): Promise<string>
  check(value: string, hashed: string): Promise<boolean>
  needsRehash(hashed: string): boolean
  info(hashed: string): { algorithm: string; options: Record<string, unknown> }
  /**
   * Whether a hash uses this hasher's algorithm with settings no stronger than its own (Laravel 11's
   * verifyConfiguration()): the hashed cast keeps such a hash. Optional: without it, `!needsRehash()` decides.
   */
  verifyConfiguration?(hashed: string): boolean
}
export const Hasher = token<Hasher>('Hashing.Hasher')
