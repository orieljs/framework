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
