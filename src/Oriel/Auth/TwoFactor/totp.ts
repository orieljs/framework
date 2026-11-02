import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_SECONDS = 30

/** RFC 4648 base32, upper case, without padding: how authenticator apps take a secret. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}

/** Base32 back to bytes; spaces, padding and case are ignored. */
export function base32Decode(text: string): Uint8Array {
  const clean = text.replace(/[\s=]/g, '').toUpperCase()
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const char of clean) {
    const index = ALPHABET.indexOf(char)
    if (index === -1) throw new Error('Not a base32 secret.')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

/** A new authenticator secret: 20 random bytes (160 bits, RFC 4226's recommendation), base32. */
export function generateSecret(): string {
  return base32Encode(new Uint8Array(randomBytes(20)))
}

/** RFC 6238 with SHA-1 and 6 digits: the code for the 30-second step that `at` (ms) falls in, or for `step` itself. */
export function totpCode(secret: string, at: number, step = Math.floor(at / 1000 / STEP_SECONDS)): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1]! & 15
  const binary = ((hmac[offset]! & 127) << 24) | (hmac[offset + 1]! << 16) | (hmac[offset + 2]! << 8) | hmac[offset + 3]!
  return String(binary % 1_000_000).padStart(6, '0')
}

/** The step a 6-digit code matches at `at` (ms), within `window` steps either way; undefined when it matches none. */
export function verifyTotp(secret: string, code: string, at: number, window = 1): number | undefined {
  if (!/^\d{6}$/.test(code)) return undefined
  const now = Math.floor(at / 1000 / STEP_SECONDS)
  let matched: number | undefined
  for (let step = now - window; step <= now + window; step++) {
    // Every step is compared, in constant time, so the time taken says nothing about which one matched.
    if (timingSafeEqual(Buffer.from(totpCode(secret, at, step)), Buffer.from(code)) && matched === undefined) matched = step
  }
  return matched
}

/** The `otpauth://` address an authenticator app reads from the QR code. */
export function otpauthUrl(options: { secret: string; issuer: string; account: string }): string {
  const issuer = encodeURIComponent(options.issuer)
  return `otpauth://totp/${issuer}:${encodeURIComponent(options.account)}?secret=${options.secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`
}
