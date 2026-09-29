import { timingSafeEqual } from 'node:crypto'

/** Constant-time string comparison (PHP's hash_equals). */
export function equals(known: string, user: string): boolean {
  const a = Buffer.from(known)
  const b = Buffer.from(user)
  return a.length === b.length && timingSafeEqual(a, b)
}
