import {
  deserialize,
  LockTimeoutError,
  roundTrip,
  serialize,
  TagsNotSupportedError,
  UnknownCacheDriverError,
  UnknownCacheStoreError,
} from '@orieljs/cache'
import { describe, expect, test } from 'vitest'

describe('errors', () => {
  test('LockTimeoutError is a reported OrielError (Laravel: LockTimeoutException isn\'t an HttpException either)', () => {
    const error = new LockTimeoutError('reports:generate')
    expect(error.kind).toBe('Server')
    expect(error.status).toBe(500)
    expect(error.message).toBe('Unable to acquire lock [reports:generate].')
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('LockTimeoutError')
  })

  test('TagsNotSupportedError names the store and points at redis', () => {
    const error = new TagsNotSupportedError('FileStore')
    expect(error.kind).toBe('Server')
    expect(error.status).toBe(500)
    expect(error.message).toMatch(/FileStore/)
    expect(error.message).toMatch(/redis/)
  })

  test('UnknownCacheStoreError and UnknownCacheDriverError name what is missing', () => {
    const storeError = new UnknownCacheStoreError('spanner')
    expect(storeError.kind).toBe('Server')
    expect(storeError.message).toMatch(/spanner/)

    const driverError = new UnknownCacheDriverError('memcached')
    expect(driverError.kind).toBe('Server')
    expect(driverError.message).toMatch(/memcached/)
  })
})

describe('serialize (values round-trip through JSON, on every driver)', () => {
  test('round-trips plain data', () => {
    expect(deserialize(serialize({ a: 1, b: [1, 2, 3], c: 'x' }))).toEqual({ a: 1, b: [1, 2, 3], c: 'x' })
    expect(roundTrip({ a: 1 })).toEqual({ a: 1 })
  })

  test('a Date becomes a string — this is a documented limit, not a bug', () => {
    const now = new Date('2026-01-01T00:00:00.000Z')
    expect(deserialize(serialize(now))).toBe('2026-01-01T00:00:00.000Z')
    expect(roundTrip(now)).toBe('2026-01-01T00:00:00.000Z')
  })

  test('undefined object properties are dropped; NaN/Infinity become null', () => {
    expect(roundTrip({ a: 1, b: undefined })).toEqual({ a: 1 })
    expect(roundTrip(Number.NaN)).toBe(null)
    expect(roundTrip(Number.POSITIVE_INFINITY)).toBe(null)
  })
})
