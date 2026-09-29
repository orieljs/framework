import { DecryptError, EncryptError, Encrypter, MissingAppKeyError, UnsupportedCipherError, parseKey } from '@orieljs/encryption'
import { describe, expect, test } from 'vitest'

/** Generated with PHP 8.4 using Laravel 11's Encrypter algorithm (openssl_encrypt, key = 'k' x 32). */
const LARAVEL = {
  key: 'base64:a2tra2tra2tra2tra2tra2tra2tra2tra2tra2tra2s=',
  cbc: 'eyJpdiI6IlZnak9FNm5EZU9zQTcyT0xsd25Ca3c9PSIsInZhbHVlIjoiMmJsZy9KNjMzM1drRnpxRHNjVWhXS3o5MGl2OWFla04vdkozZkI3UGNBUT0iLCJtYWMiOiJlYTM0M2U5MDAwMjU3MGJlN2VlMDVlMTAxYjdhZmY0MTYzOWIxNWQ4ZTU4NGY1ZTZlY2JkZGViYzcwNDU2YjA3IiwidGFnIjoiIn0=',
  gcm: 'eyJpdiI6Imhoc1FGTlRWM0tiRGx3TUwiLCJ2YWx1ZSI6IlIxVjFscGhuVnY5VC94Wmtoa3R0Y0ZweSIsIm1hYyI6IiIsInRhZyI6Ijlha29tTnJKeEZlckE3S3luenRSVHc9PSJ9',
}

const key32 = () => new Uint8Array(32).fill(7)
const decode = (payload: string) => JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as Record<string, string>
const encode = (data: Record<string, string>) => Buffer.from(JSON.stringify(data)).toString('base64')

describe('round trips', () => {
  test.each(['aes-256-cbc', 'AES-256-CBC', 'aes-256-gcm', 'AES-256-GCM'])('%s: JSON values and strings', (cipher) => {
    const e = new Encrypter(key32(), cipher)
    expect(e.decrypt(e.encrypt({ id: 1, tags: ['a'] }))).toEqual({ id: 1, tags: ['a'] })
    expect(e.decryptString(e.encryptString('plain text ✓'))).toBe('plain text ✓')
    expect(e.decrypt(e.encrypt('x', false), false)).toBe('x')
  })

  test('128-bit ciphers take 16-byte keys', () => {
    const e = new Encrypter(new Uint8Array(16).fill(1), 'aes-128-gcm')
    expect(e.decryptString(e.encryptString('ok'))).toBe('ok')
    expect(new Encrypter(new Uint8Array(16).fill(1), 'aes-128-cbc').decrypt(new Encrypter(new Uint8Array(16).fill(1), 'aes-128-cbc').encrypt(5))).toBe(5)
  })

  test('every payload uses a fresh IV', () => {
    const e = new Encrypter(key32())
    expect(e.encryptString('same')).not.toBe(e.encryptString('same'))
  })

  test('the default cipher is AES-256-GCM', () => {
    const payload = decode(new Encrypter(key32()).encryptString('x'))
    expect(payload.mac).toBe('')
    expect(Buffer.from(payload.tag!, 'base64')).toHaveLength(16)
    expect(new Encrypter(key32(), 'aes-256-gcm').decryptString(new Encrypter(key32()).encryptString('x'))).toBe('x')
  })

  test('the payload has Laravel\'s shape: CBC has a mac and an empty tag, GCM the reverse', () => {
    const cbc = decode(new Encrypter(key32(), 'aes-256-cbc').encryptString('x'))
    expect(Object.keys(cbc)).toEqual(['iv', 'value', 'mac', 'tag'])
    expect(cbc.mac).toMatch(/^[0-9a-f]{64}$/)
    expect(cbc.tag).toBe('')
    expect(Buffer.from(cbc.iv!, 'base64')).toHaveLength(16)
    const gcm = decode(new Encrypter(key32(), 'aes-256-gcm').encryptString('x'))
    expect(gcm.mac).toBe('')
    expect(Buffer.from(gcm.tag!, 'base64')).toHaveLength(16)
    expect(Buffer.from(gcm.iv!, 'base64')).toHaveLength(12)
  })

  test('encrypt() without serialization needs a string; undefined cannot be serialized', () => {
    const e = new Encrypter(key32())
    expect(() => e.encrypt(42, false)).toThrow(EncryptError)
    expect(() => e.encrypt(undefined)).toThrow('Could not encrypt the data.')
  })
})

describe('Laravel interoperability', () => {
  test('decrypts payloads produced by Laravel (CBC and GCM)', () => {
    expect(new Encrypter(parseKey(LARAVEL.key), 'aes-256-cbc').decryptString(LARAVEL.cbc)).toBe('hello from laravel')
    expect(new Encrypter(parseKey(LARAVEL.key)).decryptString(LARAVEL.gcm)).toBe('hello from laravel')
  })
})

describe('tampering and wrong keys fail closed', () => {
  const e = new Encrypter(key32(), 'aes-256-cbc')

  test('a modified value, iv or mac is rejected with "The MAC is invalid."', () => {
    const data = decode(e.encryptString('secret'))
    for (const field of ['value', 'iv', 'mac'] as const) {
      const forged = { ...data }
      const original = forged[field]!
      forged[field] = (original[0] === 'A' ? 'B' : 'A') + original.slice(1)
      expect(() => e.decryptString(encode(forged))).toThrow(field === 'iv' ? DecryptError : 'The MAC is invalid.')
    }
  })

  test('a payload from another key is rejected', () => {
    const other = new Encrypter(new Uint8Array(32).fill(9), 'aes-256-cbc')
    expect(() => e.decryptString(other.encryptString('secret'))).toThrow('The MAC is invalid.')
  })

  test('GCM: a wrong tag or ciphertext cannot be decrypted', () => {
    const g = new Encrypter(key32(), 'aes-256-gcm')
    const data = decode(g.encryptString('secret'))
    const badTag = { ...data, tag: Buffer.alloc(16, 1).toString('base64') }
    expect(() => g.decryptString(encode(badTag))).toThrow('Could not decrypt the data.')
    const shortTag = { ...data, tag: Buffer.alloc(4, 1).toString('base64') }
    expect(() => g.decryptString(encode(shortTag))).toThrow('Could not decrypt the data.')
    const noTag = { ...data, tag: '' }
    expect(() => g.decryptString(encode(noTag))).toThrow('Could not decrypt the data.')
  })

  test('CBC refuses a payload that carries a tag', () => {
    const data = decode(e.encryptString('secret'))
    expect(() => e.decryptString(encode({ ...data, tag: Buffer.alloc(16).toString('base64') }))).toThrow(
      'Unable to use tag because the cipher algorithm does not support AEAD.',
    )
  })

  test.each([
    ['not base64 json', 'garbage'],
    ['a JSON array', Buffer.from('[1,2]').toString('base64')],
    ['missing mac', encode({ iv: Buffer.alloc(16).toString('base64'), value: 'x' })],
    ['a wrong iv length', encode({ iv: Buffer.alloc(3).toString('base64'), value: 'x', mac: 'y' })],
  ])('an invalid payload (%s) is rejected', (_name, payload) => {
    expect(() => e.decrypt(payload)).toThrow('The payload is invalid.')
  })
})

describe('keys', () => {
  test('previous keys still decrypt after a rotation; new payloads use the current key', () => {
    const oldKey = new Uint8Array(32).fill(1)
    const legacy = new Encrypter(oldKey, 'aes-256-cbc').encrypt({ user: 5 })
    const rotated = new Encrypter(key32(), 'aes-256-cbc').previousKeys([oldKey])
    expect(rotated.decrypt(legacy)).toEqual({ user: 5 })
    expect(() => new Encrypter(oldKey, 'aes-256-cbc').decrypt(rotated.encrypt(1))).toThrow('The MAC is invalid.')
    const gcm = new Encrypter(key32()).previousKeys([oldKey])
    expect(gcm.decrypt(new Encrypter(oldKey).encrypt('gcm'))).toBe('gcm')
    expect(rotated.getAllKeys()).toEqual([key32(), oldKey])
    expect(rotated.getPreviousKeys()).toEqual([oldKey])
  })

  test('previous keys must fit the cipher', () => {
    expect(() => new Encrypter(key32()).previousKeys([new Uint8Array(5)])).toThrow(UnsupportedCipherError)
  })

  test('unsupported ciphers and wrong key lengths are rejected', () => {
    expect(() => new Encrypter(new Uint8Array(16))).toThrow(
      'Unsupported cipher or incorrect key length. Supported ciphers are: aes-128-cbc, aes-256-cbc, aes-128-gcm, aes-256-gcm.',
    )
    expect(() => new Encrypter(key32(), 'des')).toThrow(UnsupportedCipherError)
    expect(Encrypter.supported(key32(), 'aes-256-gcm')).toBe(true)
    expect(Encrypter.supported(key32(), 'aes-128-cbc')).toBe(false)
  })

  test('generateKey() returns random bytes sized for the cipher', () => {
    expect(Encrypter.generateKey()).toHaveLength(32)
    expect(Encrypter.generateKey('aes-128-gcm')).toHaveLength(16)
    expect(Encrypter.generateKey()).not.toEqual(Encrypter.generateKey())
  })

  test('parseKey() decodes base64: keys, uses other keys as UTF-8 and rejects an empty key', () => {
    expect(parseKey(LARAVEL.key)).toEqual(new Uint8Array(32).fill(0x6b))
    expect(parseKey('k'.repeat(32))).toEqual(new Uint8Array(32).fill(0x6b))
    expect(() => parseKey('')).toThrow(MissingAppKeyError)
    expect(() => parseKey(undefined)).toThrow('No application encryption key has been specified.')
  })

  test('getKey() returns the key', () => {
    expect(new Encrypter(key32()).getKey()).toEqual(key32())
  })

  test('the errors are reported 500s (kind Server)', () => {
    for (const error of [new DecryptError('x'), new EncryptError('x'), new MissingAppKeyError(), new UnsupportedCipherError()]) {
      expect(error).toBeInstanceOf(Error)
      expect(error).toMatchObject({ kind: 'Server', status: 500 })
    }
  })
})
