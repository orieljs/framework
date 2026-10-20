import { builtinRules, InvalidRuleParameterError, ValidatorImpl } from '@orieljs/validation'
import { afterEach, describe, expect, test, vi } from 'vitest'

const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules).passes()

const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>) => {
  const validator = new ValidatorImpl(data, rules as never, {}, {}, builtinRules)
  await validator.passes()
  return validator.errors().toObject()
}

afterEach(() => void vi.useRealTimers())

describe('after_or_equal, before_or_equal and date_equals', () => {
  test('compare with a date, a keyword or another field, as before and after do', async () => {
    expect(await passes({ starts: '2026-01-10' }, { starts: 'after_or_equal:2026-01-10' })).toBe(true)
    expect(await passes({ starts: '2026-01-09' }, { starts: 'after_or_equal:2026-01-10' })).toBe(false)
    expect(await passes({ starts: '2026-01-10', ends: '2026-01-10' }, { starts: 'before_or_equal:ends' })).toBe(true)
    expect(await passes({ starts: '2026-01-11', ends: '2026-01-10' }, { starts: 'before_or_equal:ends' })).toBe(false)
    vi.useFakeTimers({ now: new Date(2026, 4, 20, 15, 30), toFake: ['Date'] })
    expect(await passes({ day: '2026-05-20' }, { day: 'date_equals:today' })).toBe(true)
    expect(await passes({ day: '2026-05-21' }, { day: 'date_equals:today' })).toBe(false)
  })

  test("the messages show a date as written and another field by its name, as Laravel's", async () => {
    expect(await errors({ starts: '2026-01-09' }, { starts: 'after_or_equal:2026-01-10' })).toEqual({
      starts: ['The starts field must be a date after or equal to 2026-01-10.'],
    })
    expect(await errors({ starts: '2026-02-01', ends_at: '2026-01-10' }, { starts: 'before_or_equal:ends_at' })).toEqual({
      starts: ['The starts field must be a date before or equal to ends at.'],
    })
    expect(await errors({ starts: '2026-02-01', ends_at: '2026-01-10' }, { starts: 'before:ends_at' })).toEqual({
      starts: ['The starts field must be a date before ends at.'],
    })
    expect(await errors({ day: '2026-01-02' }, { day: 'date_equals:2026-01-01' })).toEqual({ day: ['The day field must be a date equal to 2026-01-01.'] })
  })
})

describe("date_format: PHP's format characters, and the value must read back the same", () => {
  const cases: Array<[format: string, value: string | number, passes: boolean]> = [
    ['Y-m-d', '2026-02-28', true],
    ['Y-m-d', '2026-02-30', false],
    ['Y-m-d', '2026-2-28', false],
    ['H:i', '14:30', true],
    ['H:i', '24:00', false],
    ['H:i', '9:30', false],
    ['G:i', '9:30', true],
    ['Y-m-d\\TH:i:sP', '2026-01-02T10:00:00+02:00', true],
    ['Y-m-d\\TH:i:sP', '2026-01-02T10:00:00Z', false],
    ['Y-m-d\\TH:i:sp', '2026-01-02T10:00:00Z', true],
    ['D d M Y', 'Fri 02 Jan 2026', true],
    ['D d M Y', 'Sat 02 Jan 2026', false],
    ['U', '1767225600', true],
    ['U', 1767225600, true],
    ['Y', 2026, true],
    ['jS F Y', '2nd January 2026', true],
    ['jS F Y', '2th January 2026', false],
    ['g:i A', '2:05 PM', true],
    ['g:i A', '14:05 PM', false],
    ['Y-m-d H:i:s.v', '2026-01-02 10:00:00.123', true],
    ['Y-m-d H:i:s.u', '2026-01-02 10:00:00.123456', true],
    ['d/m/Y', '15/02/2026', true],
    ['y-m-d', '26-01-02', true],
    ['l jS \\of F Y', 'Friday 2nd of January 2026', true],
    ['M j Y', 'jan 2 2026', false],
    ['M j Y', 'Jan 2 2026', true],
    ['Y-m-d O', '2026-01-02 +0530', true],
    ['Y-m-d', '2026-01-02 ', false],
  ]
  test.each(cases)('%s with %s: %s (the same as PHP 8.4)', async (format, value, expected) => {
    expect(await passes({ day: value }, { day: `date_format:${format}` })).toBe(expected)
  })

  test('several formats: any one of them (a comma separates them, as in Laravel); anything but text or a number fails', async () => {
    expect(await passes({ day: '15/02/2026' }, { day: 'date_format:Y-m-d,d/m/Y' })).toBe(true)
    expect(await passes({ day: ['2026-01-01'] }, { day: 'date_format:Y-m-d' })).toBe(false)
    expect(await passes({ day: true }, { day: 'date_format:Y-m-d' })).toBe(false)
    expect(await errors({ day: '2026/01/01' }, { day: 'date_format:Y-m-d' })).toEqual({ day: ['The day field must match the format Y-m-d.'] })
  })

  test('a format character the rule cannot read is a mistake in the rule', async () => {
    await expect(passes({ day: '2026-W01' }, { day: 'date_format:o-\\WW' })).rejects.toThrow(InvalidRuleParameterError)
  })

  test('before and after read the value, a literal and another field with the date_format', async () => {
    expect(await passes({ starts: '15/02/2026' }, { starts: 'date_format:d/m/Y|after:01/02/2026' })).toBe(true)
    expect(await passes({ starts: '15/01/2026' }, { starts: 'date_format:d/m/Y|after:01/02/2026' })).toBe(false)
    const rules = { starts: 'date_format:d/m/Y', ends: 'date_format:d/m/Y|after:starts' }
    expect(await passes({ starts: '10/02/2026', ends: '05/03/2026' }, rules)).toBe(true)
    expect(await passes({ starts: '10/03/2026', ends: '05/03/2026' }, rules)).toBe(false)
    expect(await passes({ at: '16:59' }, { at: 'date_format:H:i|before:17:00' })).toBe(true)
    expect(await passes({ at: '17:30' }, { at: 'date_format:H:i|before:17:00' })).toBe(false)
  })
})

describe("another field that is missing, null or not a date, as Laravel's compareDates() and checkDateTimeOrder()", () => {
  test('with date_format: a missing or null other field passes; one that is there but not a date fails', async () => {
    expect(await passes({ ends: '05/03/2026' }, { ends: 'date_format:d/m/Y|after:starts' })).toBe(true)
    expect(await passes({ ends: '05/03/2026' }, { ends: 'date_format:d/m/Y|before:starts' })).toBe(true)
    expect(await passes({ starts: null, ends: '05/03/2026' }, { starts: 'nullable', ends: 'date_format:d/m/Y|after:starts' })).toBe(true)
    expect(await passes({ starts: null, ends: '2026-03-05' }, { ends: 'date_format:Y-m-d|date_equals:starts' })).toBe(true)
    expect(await passes({ starts: 'soon', ends: '05/03/2026' }, { ends: 'date_format:d/m/Y|after:starts' })).toBe(false)
  })

  test('without date_format: PHP compares the timestamp with null as booleans, so after and after_or_equal pass, the rest fail', async () => {
    for (const data of [{ ends: '2026-03-05' }, { ends: '2026-03-05', starts: null }, { ends: '2026-03-05', starts: 'soon' }]) {
      expect(await passes(data, { ends: 'after:starts' }), JSON.stringify(data)).toBe(true)
      expect(await passes(data, { ends: 'after_or_equal:starts' }), JSON.stringify(data)).toBe(true)
      expect(await passes(data, { ends: 'before:starts' }), JSON.stringify(data)).toBe(false)
      expect(await passes(data, { ends: 'before_or_equal:starts' }), JSON.stringify(data)).toBe(false)
      expect(await passes(data, { ends: 'date_equals:starts' }), JSON.stringify(data)).toBe(false)
    }
    expect(await errors({ ends: '2026-03-05' }, { ends: 'before:starts' })).toEqual({ ends: ['The ends field must be a date before starts.'] })
  })
})

describe('numbers, as compareDates() reads them', () => {
  test('with date_format: a number reads with the format, in the value and in the other field', async () => {
    expect(await passes({ year: 2026 }, { year: 'date_format:Y|after:2020' })).toBe(true)
    expect(await passes({ year: 2019 }, { year: 'date_format:Y|after:2020' })).toBe(false)
    expect(await passes({ year: 2026, from_at: 2020 }, { year: 'date_format:Y|after:from_at' })).toBe(true)
    expect(await passes({ year: 2026, from_at: 2030 }, { year: 'date_format:Y|after:from_at' })).toBe(false)
  })

  test('without date_format: a number is seconds since the epoch, in the value and in the other field', async () => {
    expect(await passes({ at: 1767225600 }, { at: 'after:2025-01-01' })).toBe(true)
    expect(await passes({ at: 1767225600.5 }, { at: 'after:2025-01-01' })).toBe(true)
    expect(await passes({ at: 1767225600 }, { at: 'before:2025-01-01' })).toBe(false)
    expect(await passes({ at: 1767225600, from_at: 1767225500 }, { at: 'after:from_at' })).toBe(true)
    expect(await passes({ at: 1767225600, from_at: 1767225700 }, { at: 'after:from_at' })).toBe(false)
    expect(await passes({ at: '2026-01-02', from_at: 1767225600 }, { at: 'after:from_at' })).toBe(true)
    expect(await passes({ at: '2025-12-31', from_at: 1767225600 }, { at: 'after:from_at' })).toBe(false)
    expect(await passes({ at: true }, { at: 'after:2025-01-01' })).toBe(false)
  })
})

describe(':date in the message', () => {
  test('a literal the date_format reads shows as written', async () => {
    expect(await errors({ at: '17:30' }, { at: 'date_format:H:i|before:17:00' })).toEqual({ at: ['The at field must be a date before 17:00.'] })
    expect(await errors({ day: '15/03/2026' }, { day: 'date_format:d/m/Y|before:15/02/2026' })).toEqual({
      day: ['The day field must be a date before 15/02/2026.'],
    })
  })
})
