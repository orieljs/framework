import { token } from './Container'

export interface Encrypter {
  /** JSON-serializes unless serialize=false (then value must be a string). AES-256-GCM, keyed by APP_KEY. */
  encrypt(value: unknown, serialize?: boolean): string
  decrypt<T = unknown>(payload: string, unserialize?: boolean): T
  encryptString(value: string): string
  decryptString(payload: string): string
  getKey(): Uint8Array
}
export const Encrypter = token<Encrypter>('Encryption.Encrypter')
