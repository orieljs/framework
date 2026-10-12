import { Str } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

describe('Str.isUuid()', () => {
  test.each([
    ['a0a2a2d2-0b87-4a18-83f2-2529882be2de', true],
    ['A0A2A2D2-0B87-4A18-83F2-2529882BE2DE', true],
    ['00000000-0000-0000-0000-000000000000', true],
    ['a0a2a2d2-0b87-4a18-83f2-2529882be2d', false],
    ['a0a2a2d20b874a1883f22529882be2de', false],
    ['a0a2a2d2-0b87-4a18-83f2-2529882be2de\n', false],
    ['g0a2a2d2-0b87-4a18-83f2-2529882be2de', false],
    ['not-a-uuid', false],
    ['', false],
  ])('%j → %s (Laravel\'s pattern, any version)', (value, expected) => {
    expect(Str.isUuid(value)).toBe(expected)
  })

  test('anything but a string is not a UUID', () => {
    expect(Str.isUuid(123)).toBe(false)
    expect(Str.isUuid(null)).toBe(false)
    expect(Str.isUuid(undefined)).toBe(false)
  })
})

describe('Str.isUlid()', () => {
  test.each([
    ['01ARZ3NDEKTSV4RRFFQ69G5FAV', true],
    ['01arz3ndektsv4rrffq69g5fav', true],
    ['7ZZZZZZZZZZZZZZZZZZZZZZZZZ', true],
    ['8ZZZZZZZZZZZZZZZZZZZZZZZZZ', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FA', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAVX', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAI', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAL', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAO', false],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAU', false],
    ['', false],
  ])('%j → %s (26 Crockford base-32 characters, the first at most 7)', (value, expected) => {
    expect(Str.isUlid(value)).toBe(expected)
  })

  test('anything but a string is not a ULID', () => {
    expect(Str.isUlid(42)).toBe(false)
  })
})

describe('Str.uuid7()', () => {
  test('is a version 7, RFC 9562 variant UUID in lower case', () => {
    const uuid = Str.uuid7()
    expect(uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
    expect(Str.isUuid(uuid)).toBe(true)
    expect(Str.uuid7()).not.toBe(uuid)
  })

  test('starts with the time in milliseconds, so later ones sort after earlier ones', () => {
    const at = new Date('2026-10-11T08:00:00.000Z')
    const uuid = Str.uuid7(at)
    expect(Number.parseInt(uuid.replace(/-/g, '').slice(0, 12), 16)).toBe(at.getTime())
    expect(Str.uuid7(new Date(at.getTime() + 1)) > uuid).toBe(true)
  })

  test('rejects a time its 48-bit field cannot hold: before 1970, after 10889, or an invalid date', () => {
    const message = 'The timestamp must be between 1970-01-01 and 10889-08-02.'
    expect(() => Str.uuid7(new Date('1965-01-01'))).toThrow(new TypeError(message))
    expect(() => Str.uuid7(new Date(2 ** 48))).toThrow(new TypeError(message))
    expect(() => Str.uuid7(new Date('not a date'))).toThrow(new TypeError(message))
    expect(Str.uuid7(new Date(0)).startsWith('00000000-0000-7')).toBe(true)
    expect(Str.uuid7(new Date(2 ** 48 - 1)).startsWith('ffffffff-ffff-7')).toBe(true)
  })
})

describe('Str.ulid()', () => {
  test('is 26 upper-case Crockford characters, a valid ULID', () => {
    const ulid = Str.ulid()
    expect(ulid).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    expect(Str.isUlid(ulid)).toBe(true)
    expect(Str.ulid()).not.toBe(ulid)
  })

  test('starts with the time in milliseconds (ten characters), so later ones sort after earlier ones', () => {
    expect(Str.ulid(new Date(1469918176385)).slice(0, 10)).toBe('01ARYZ6S41')
    const at = new Date('2026-10-11T08:00:00.000Z')
    expect(Str.ulid(new Date(at.getTime() + 1)) > Str.ulid(at)).toBe(true)
  })

  test('rejects a time its 48-bit field cannot hold: before 1970, after 10889, or an invalid date', () => {
    const message = 'The timestamp must be between 1970-01-01 and 10889-08-02.'
    expect(() => Str.ulid(new Date('1965-01-01'))).toThrow(new TypeError(message))
    expect(() => Str.ulid(new Date(2 ** 48))).toThrow(new TypeError(message))
    expect(() => Str.ulid(new Date('not a date'))).toThrow(new TypeError(message))
    expect(Str.ulid(new Date(0)).slice(0, 10)).toBe('0000000000')
    expect(Str.ulid(new Date(2 ** 48 - 1)).slice(0, 10)).toBe('7ZZZZZZZZZ')
  })
})
