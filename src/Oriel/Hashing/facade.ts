import { Hasher } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'
import type { BcryptHasher } from './BcryptHasher'
import type { HashManager } from './HashManager'

const manager = (): HashManager => inject(Hasher) as HashManager

/** The Hash facade. `Hash.driver('argon2id')` and `Hash.isHashed()` need the HashManager binding. */
export const Hash = facade(Hasher, {
  driver: (name?: string): Hasher => manager().driver(name),
  isHashed: (value: string): boolean => manager().isHashed(value),
})

/** bcrypt() helper: hashes with the bcrypt driver whatever the default driver is (Laravel's bcrypt()). */
export function bcrypt(value: string, options: { rounds?: number } = {}): Promise<string> {
  return (manager().driver('bcrypt') as BcryptHasher).make(value, options)
}
