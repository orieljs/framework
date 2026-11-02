import { randomBytes } from 'node:crypto'
import { base32Decode, base32Encode, generateSecret, otpauthUrl, totpCode, verifyTotp } from '@orieljs/auth'
import { describe, expect, test } from 'vitest'

/** RFC 6238's SHA-1 secret, the ASCII "12345678901234567890", in base32. */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const seconds = (s: number) => s * 1000

describe('TOTP', () => {
  test("RFC 6238's SHA-1 vectors, cut to 6 digits", () => {
    expect(totpCode(RFC_SECRET, seconds(59))).toBe('287082')
    expect(totpCode(RFC_SECRET, seconds(1111111109))).toBe('081804')
    expect(totpCode(RFC_SECRET, seconds(1111111111))).toBe('050471')
    expect(totpCode(RFC_SECRET, seconds(1234567890))).toBe('005924')
    expect(totpCode(RFC_SECRET, seconds(2000000000))).toBe('279037')
  })

  test('drift of one step is accepted, two is not', () => {
    const at = seconds(1234567890)
    const code = totpCode(RFC_SECRET, at)
    const step = Math.floor(1234567890 / 30)
    expect(verifyTotp(RFC_SECRET, code, at)).toBe(step)
    expect(verifyTotp(RFC_SECRET, code, at + seconds(30))).toBe(step)
    expect(verifyTotp(RFC_SECRET, code, at - seconds(30))).toBe(step)
    expect(verifyTotp(RFC_SECRET, code, at + seconds(60))).toBeUndefined()
    expect(verifyTotp(RFC_SECRET, code, at - seconds(60))).toBeUndefined()
    expect(verifyTotp(RFC_SECRET, '000000', at)).toBeUndefined()
  })

  test('base32 round-trips; a secret is 20 random bytes', () => {
    const bytes = new Uint8Array(randomBytes(37))
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
    expect(base32Encode(new TextEncoder().encode('12345678901234567890'))).toBe(RFC_SECRET)
    expect(base32Decode('gezd gnbv')).toEqual(base32Decode('GEZDGNBV'))
    const secret = generateSecret()
    expect(secret).toMatch(/^[A-Z2-7]+$/)
    expect(base32Decode(secret)).toHaveLength(20)
    expect(generateSecret()).not.toBe(secret)
  })

  test('the otpauth URL an authenticator app reads', () => {
    expect(otpauthUrl({ secret: RFC_SECRET, issuer: 'Oriel JS', account: 'a@b.c' })).toBe(
      `otpauth://totp/Oriel%20JS:a%40b.c?secret=${RFC_SECRET}&issuer=Oriel%20JS&algorithm=SHA1&digits=6&period=30`,
    )
  })
})
