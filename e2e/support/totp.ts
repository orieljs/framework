import { createHmac } from 'node:crypto'

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** RFC 4648 base32 (the setup key), without padding or spaces, to bytes. */
function base32(secret: string): Buffer {
  let bits = ''
  for (const char of secret.replace(/[\s=]/g, '').toUpperCase()) {
    const value = BASE32.indexOf(char)
    if (value < 0) throw new Error(`Not a base32 setup key: ${secret}`)
    bits += value.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

/**
 * The code an authenticator app shows for `secret` at `at` (milliseconds; now by default): RFC 6238 with the apps'
 * defaults, HMAC-SHA1, 30-second steps, six digits. Written apart from the framework's, so the specs check it.
 */
export function totp(secret: string, at: number = Date.now()): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const hmac = createHmac('sha1', base32(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1]! & 0x0f
  const binary = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(binary).padStart(6, '0')
}

/** A six-digit code the app doesn't show for `secret` in the steps around now, so a server with a window refuses it. */
export function wrongCode(secret: string, at: number = Date.now()): string {
  const near = new Set([-60_000, -30_000, 0, 30_000, 60_000].map((step) => totp(secret, at + step)))
  for (let code = 0; ; code++) {
    const candidate = String(code).padStart(6, '0')
    if (!near.has(candidate)) return candidate
  }
}
