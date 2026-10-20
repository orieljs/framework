import { createHmac, timingSafeEqual } from 'node:crypto'

/** JSON with object keys sorted at every level, so the browser's key order can't change the checksum. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

/** HMAC-SHA256 (hex) of the snapshot's data and memo, keyed by APP_KEY. */
export function checksum(key: Uint8Array, payload: { data: unknown; memo: unknown }): string {
  return createHmac('sha256', key).update(canonicalJson({ data: payload.data, memo: payload.memo })).digest('hex')
}

/** Constant-time comparison of a snapshot's checksum with the expected one. */
export function verifyChecksum(key: Uint8Array, payload: { data: unknown; memo: unknown }, given: unknown): boolean {
  if (typeof given !== 'string') return false
  const expected = Buffer.from(checksum(key, payload), 'utf8')
  const actual = Buffer.from(given, 'utf8')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** The HMAC of a signed value: its purpose and its payload, so a value signed for one use can't stand in for another. */
function signatureOf(key: Uint8Array, purpose: string, payload: string): string {
  return createHmac('sha256', key).update(`${purpose}|${payload}`).digest('base64url')
}

/**
 * `value` as a token the browser can hold and send back: base64url(JSON), a dot, and its HMAC-SHA256 keyed by
 * APP_KEY for `purpose`. verifiedValue() gives the value back only when the token is untouched.
 */
export function signValue(key: Uint8Array, purpose: string, value: unknown): string {
  const payload = Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  return `${payload}.${signatureOf(key, purpose, payload)}`
}

/** The value of a token signValue() made for `purpose`, or undefined when it is anything else. */
export function verifiedValue(key: Uint8Array, purpose: string, token: unknown): unknown {
  if (typeof token !== 'string') return undefined
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return undefined
  const payload = token.slice(0, dot)
  const expected = Buffer.from(signatureOf(key, purpose, payload), 'utf8')
  const given = Buffer.from(token.slice(dot + 1), 'utf8')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown
  } catch {
    return undefined
  }
}
