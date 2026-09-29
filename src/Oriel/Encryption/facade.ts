import { Encrypter } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'

/** The Crypt facade (Laravel's Illuminate\Support\Facades\Crypt). */
export const Crypt = facade(Encrypter)

/** encrypt() helper: JSON-serializes unless serialize is false. */
export function encrypt(value: unknown, serialize = true): string {
  return inject(Encrypter).encrypt(value, serialize)
}

/** decrypt() helper. */
export function decrypt<T = unknown>(payload: string, unserialize = true): T {
  return inject(Encrypter).decrypt<T>(payload, unserialize)
}
