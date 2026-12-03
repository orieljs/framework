import { createCipheriv, createDecipheriv, createHmac, createSecretKey, type KeyObject, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Encrypter as EncrypterContract } from '@orieljs/contracts'
import { DecryptError, EncryptError, MissingAppKeyError, UnsupportedCipherError } from './errors'

export type CipherName = 'aes-128-cbc' | 'aes-256-cbc' | 'aes-128-gcm' | 'aes-256-gcm'

interface CipherSpec {
  size: number
  aead: boolean
  ivLength: number
}

/** Laravel's Encrypter::$supportedCiphers, with the IV length openssl_cipher_iv_length() reports. */
const CIPHERS: Record<CipherName, CipherSpec> = {
  'aes-128-cbc': { size: 16, aead: false, ivLength: 16 },
  'aes-256-cbc': { size: 32, aead: false, ivLength: 16 },
  'aes-128-gcm': { size: 16, aead: true, ivLength: 12 },
  'aes-256-gcm': { size: 32, aead: true, ivLength: 12 },
}

interface Payload {
  iv: string
  value: string
  mac: string
  tag?: string
}

const cipherSpec = (cipher: string): CipherSpec | undefined =>
  Object.hasOwn(CIPHERS, cipher.toLowerCase()) ? CIPHERS[cipher.toLowerCase() as CipherName] : undefined

/** Constant-time string comparison (hash_equals). */
function equals(known: string, user: string): boolean {
  const a = Buffer.from(known)
  const b = Buffer.from(user)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Turns config('app.key') into key bytes: `base64:...` is decoded, anything else is used as UTF-8 bytes
 * (Laravel's EncryptionServiceProvider::parseKey). Throws MissingAppKeyError when the key is empty.
 */
export function parseKey(key: string | undefined | null): Uint8Array {
  if (typeof key !== 'string' || key === '') throw new MissingAppKeyError()
  return key.startsWith('base64:') ? new Uint8Array(Buffer.from(key.slice(7), 'base64')) : new Uint8Array(Buffer.from(key, 'utf8'))
}

/**
 * Laravel's Illuminate\Encryption\Encrypter. Payloads are base64(JSON {iv, value, mac, tag}):
 * - CBC: `value` is base64 ciphertext, `mac` = hex HMAC-SHA256(iv + value) under the key, `tag` is ''.
 * - GCM: `mac` is '' and `tag` is the base64 authentication tag.
 * Values are JSON-serialized (not PHP-serialized), so only encryptString() payloads are interchangeable with PHP.
 */
export class Encrypter implements EncrypterContract {
  readonly #key: Uint8Array
  readonly #cipher: CipherName
  #previousKeys: Uint8Array[] = []
  // Each key as a KeyObject, made once: handing raw bytes to node:crypto checks and copies them on every call.
  readonly #keyObject: KeyObject
  #previousKeyObjects: KeyObject[] = []

  constructor(key: Uint8Array, cipher: string = 'aes-256-gcm') {
    if (!Encrypter.supported(key, cipher)) throw new UnsupportedCipherError()
    this.#key = key
    this.#keyObject = createSecretKey(key)
    this.#cipher = cipher.toLowerCase() as CipherName
  }

  /** Whether the key length fits the cipher. */
  static supported(key: Uint8Array, cipher: string): boolean {
    const spec = cipherSpec(cipher)
    return spec !== undefined && key.byteLength === spec.size
  }

  /** Random key bytes for the cipher (key:generate base64-encodes them). */
  static generateKey(cipher: string = 'aes-256-gcm'): Uint8Array {
    const spec = cipherSpec(cipher)
    if (spec === undefined) throw new UnsupportedCipherError()
    return new Uint8Array(randomBytes(spec.size))
  }

  encrypt(value: unknown, serialize = true): string {
    const plain = serialize ? JSON.stringify(value) : value
    if (typeof plain !== 'string') throw new EncryptError('Could not encrypt the data.')
    const spec = CIPHERS[this.#cipher]
    const ivBytes = randomBytes(spec.ivLength)
    let encrypted: string
    let tagBytes: Buffer | undefined
    try {
      const cipher = createCipheriv(this.#cipher, this.#keyObject, ivBytes)
      encrypted = cipher.update(plain, 'utf8', 'base64') + cipher.final('base64')
      if (spec.aead) tagBytes = (cipher as unknown as { getAuthTag(): Buffer }).getAuthTag()
    } catch {
      throw new EncryptError('Could not encrypt the data.')
    }
    const iv = ivBytes.toString('base64')
    const tag = tagBytes?.toString('base64') ?? ''
    const mac = spec.aead ? '' : this.#hash(iv, encrypted, this.#keyObject)
    return Buffer.from(JSON.stringify({ iv, value: encrypted, mac, tag })).toString('base64')
  }

  encryptString(value: string): string {
    return this.encrypt(value, false)
  }

  decrypt<T = unknown>(payload: string, unserialize = true): T {
    const data = this.#payload(payload)
    const spec = CIPHERS[this.#cipher]
    const iv = Buffer.from(data.iv, 'base64')
    const tag = data.tag === undefined || data.tag === '' ? undefined : Buffer.from(data.tag, 'base64')
    if (spec.aead && tag?.length !== 16) throw new DecryptError('Could not decrypt the data.')
    if (!spec.aead && tag !== undefined) {
      throw new DecryptError('Unable to use tag because the cipher algorithm does not support AEAD.')
    }

    let foundValidMac = false
    let decrypted: string | undefined
    for (const key of [this.#keyObject, ...this.#previousKeyObjects]) {
      if (!spec.aead) {
        foundValidMac = foundValidMac || equals(this.#hash(data.iv, data.value, key), data.mac)
        if (!foundValidMac) continue
      }
      decrypted = this.#decryptWith(key, iv, data.value, tag)
      if (decrypted !== undefined) break
    }
    if (!spec.aead && !foundValidMac) throw new DecryptError('The MAC is invalid.')
    if (decrypted === undefined) throw new DecryptError('Could not decrypt the data.')
    if (!unserialize) return decrypted as T
    try {
      return JSON.parse(decrypted) as T
    } catch {
      throw new DecryptError('Could not decrypt the data.')
    }
  }

  decryptString(payload: string): string {
    return this.decrypt<string>(payload, false)
  }

  getKey(): Uint8Array {
    return this.#key
  }

  /** The current key first, then the previous keys (Laravel's getAllKeys()). */
  getAllKeys(): Uint8Array[] {
    return [this.#key, ...this.#previousKeys]
  }

  getPreviousKeys(): Uint8Array[] {
    return [...this.#previousKeys]
  }

  /** Keys that still decrypt (config('app.previous_keys')). Each must fit the cipher. */
  previousKeys(keys: Uint8Array[]): this {
    for (const key of keys) if (!Encrypter.supported(key, this.#cipher)) throw new UnsupportedCipherError()
    this.#previousKeys = [...keys]
    this.#previousKeyObjects = keys.map((key) => createSecretKey(key))
    return this
  }

  #hash(iv: string, value: string, key: KeyObject): string {
    return createHmac('sha256', key).update(iv + value).digest('hex')
  }

  #decryptWith(key: KeyObject, iv: Buffer, value: string, tag: Buffer | undefined): string | undefined {
    try {
      const decipher = createDecipheriv(this.#cipher, key, iv)
      if (tag !== undefined) (decipher as unknown as { setAuthTag(tag: Buffer): void }).setAuthTag(tag)
      return decipher.update(value, 'base64', 'utf8') + decipher.final('utf8')
    } catch {
      return undefined
    }
  }

  /** Decodes and validates the payload (Laravel's getJsonPayload + validPayload). */
  #payload(payload: string): Payload {
    let data: unknown
    try {
      data = typeof payload === 'string' ? JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) : undefined
    } catch {
      data = undefined
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new DecryptError('The payload is invalid.')
    const record = data as Record<string, unknown>
    for (const item of ['iv', 'value', 'mac']) {
      if (typeof record[item] !== 'string') throw new DecryptError('The payload is invalid.')
    }
    if (record.tag !== undefined && record.tag !== null && typeof record.tag !== 'string') {
      throw new DecryptError('The payload is invalid.')
    }
    if (Buffer.from(record.iv as string, 'base64').length !== CIPHERS[this.#cipher].ivLength) {
      throw new DecryptError('The payload is invalid.')
    }
    return {
      iv: record.iv as string,
      value: record.value as string,
      mac: record.mac as string,
      ...(typeof record.tag === 'string' ? { tag: record.tag } : {}),
    }
  }
}
