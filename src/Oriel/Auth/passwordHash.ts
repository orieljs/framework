import { createHmac } from 'node:crypto'
import { equals } from './equals'

/** The session key that holds a guard's keyed password hash. */
export const passwordHashKey = (guard: string): string => `password_hash_${guard}`

/** What the session keeps: keyed, because a database session's payload isn't encrypted and the password hash mustn't sit there. */
export function sessionPasswordHash(passwordHash: string, key: Uint8Array): string {
  return createHmac('sha256', key).update(passwordHash).digest('hex')
}

/** Whether `stored` was made from this password hash under any of the keys, so rotating the app key signs nobody out. */
export function matchesSessionPasswordHash(passwordHash: string, stored: string, keys: Uint8Array[]): boolean {
  return keys.some((key) => equals(sessionPasswordHash(passwordHash, key), stored))
}
