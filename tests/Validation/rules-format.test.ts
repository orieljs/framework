import { builtinRules } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

function serverError(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

/** A local YYYY-MM-DD string `offset` days from today. */
function ymd(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'field', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

describe('email', () => {
  test('accepts a plausible address, rejects the rest', async () => {
    expect(await builtinRules.email!.validate(ctx({ value: 'a@b.com' }))).toBe(true)
    expect(await builtinRules.email!.validate(ctx({ value: 'not-an-email' }))).toBe(false)
    expect(await builtinRules.email!.validate(ctx({ value: 5 }))).toBe(false)
  })
})

describe('url', () => {
  test('accepts a parseable absolute URL, rejects the rest', async () => {
    expect(await builtinRules.url!.validate(ctx({ value: 'https://example.com/x' }))).toBe(true)
    expect(await builtinRules.url!.validate(ctx({ value: 'not a url' }))).toBe(false)
  })
})

describe('uuid', () => {
  test('accepts a v4 UUID case-insensitively, rejects the rest', async () => {
    expect(await builtinRules.uuid!.validate(ctx({ value: '3fa85f64-5717-4562-b3fc-2c963f66afa6' }))).toBe(true)
    expect(await builtinRules.uuid!.validate(ctx({ value: 'not-a-uuid' }))).toBe(false)
  })
})

describe('alpha / alpha_num / alpha_dash', () => {
  const passes = async (rule: 'alpha' | 'alpha_num' | 'alpha_dash', value: unknown, parameters: string[] = []) =>
    builtinRules[rule]!.validate(ctx({ value, parameters }))

  test('alpha accepts letters and marks of any script', async () => {
    for (const value of ['abcXYZ', 'José', 'Ελλάδα', '中文', 'é', 'e\u0301']) expect([value, await passes('alpha', value)]).toEqual([value, true])
    for (const value of ['abc1', 'José Luis', '🙂', '', 'a-b']) expect([value, await passes('alpha', value)]).toEqual([value, false])
  })

  test("alpha_num adds any script's numbers", async () => {
    for (const value of ['abc123', 'abc١٢٣', 'José2']) expect([value, await passes('alpha_num', value)]).toEqual([value, true])
    for (const value of ['abc-123', 'a b']) expect([value, await passes('alpha_num', value)]).toEqual([value, false])
  })

  test('alpha_dash adds - and _', async () => {
    for (const value of ['abc-123_x', 'josé-luis_2', 'ü_١']) expect([value, await passes('alpha_dash', value)]).toEqual([value, true])
    for (const value of ['abc 123', 'a.b']) expect([value, await passes('alpha_dash', value)]).toEqual([value, false])
  })

  test(':ascii keeps the old rule', async () => {
    expect(await passes('alpha', 'abcXYZ', ['ascii'])).toBe(true)
    expect(await passes('alpha', 'José', ['ascii'])).toBe(false)
    expect(await passes('alpha_num', 'abc123', ['ascii'])).toBe(true)
    expect(await passes('alpha_num', 'abc١٢٣', ['ascii'])).toBe(false)
    expect(await passes('alpha_dash', 'abc-123_x', ['ascii'])).toBe(true)
    expect(await passes('alpha_dash', 'josé-luis', ['ascii'])).toBe(false)
  })
})

describe('regex', () => {
  test('a /pattern/flags parameter applies the flags', async () => {
    expect(await builtinRules.regex!.validate(ctx({ value: 'ABC', parameters: ['/^[a-z]+$/i'] }))).toBe(true)
    expect(await builtinRules.regex!.validate(ctx({ value: 'ABC', parameters: ['/^[a-z]+$/'] }))).toBe(false)
  })
  test('a bare pattern with no slashes works too', async () => {
    expect(await builtinRules.regex!.validate(ctx({ value: '123', parameters: ['^\\d+$'] }))).toBe(true)
  })

  test('an invalid pattern or flags is a developer error: kind "Server", status 500', () => {
    for (const pattern of ['/[/', '/abc/zz', '(']) {
      expect(serverError(() => builtinRules.regex!.validate(ctx({ value: 'x', parameters: [pattern] })))).toMatchObject({
        kind: 'Server',
        status: 500,
      })
    }
  })
})

describe('confirmed', () => {
  test('matches the <attribute>_confirmation sibling at the same concrete path', async () => {
    const data = { password: 'secret', password_confirmation: 'secret' }
    expect(await builtinRules.confirmed!.validate(ctx({ attribute: 'password', value: 'secret', data }))).toBe(true)
    const mismatched = { password: 'secret', password_confirmation: 'nope' }
    expect(
      await builtinRules.confirmed!.validate(ctx({ attribute: 'password', value: 'secret', data: mismatched })),
    ).toBe(false)
  })

  test('works for a wildcard-expanded field', async () => {
    const data = { items: [{ password: 'a', password_confirmation: 'a' }] }
    expect(
      await builtinRules.confirmed!.validate(
        ctx({ attribute: 'items.0.password', value: 'a', data }),
      ),
    ).toBe(true)
  })
})

describe('same / different', () => {
  test('same passes only when the two fields are equal', async () => {
    const data = { password: 'x', password_confirmation: 'x' }
    expect(
      await builtinRules.same!.validate(ctx({ value: 'x', parameters: ['password_confirmation'], data })),
    ).toBe(true)
    expect(
      await builtinRules.same!.validate(ctx({ value: 'y', parameters: ['password_confirmation'], data })),
    ).toBe(false)
  })
  test('different passes only when the two fields differ', async () => {
    const data = { old_password: 'x' }
    expect(
      await builtinRules.different!.validate(ctx({ value: 'y', parameters: ['old_password'], data })),
    ).toBe(true)
    expect(
      await builtinRules.different!.validate(ctx({ value: 'x', parameters: ['old_password'], data })),
    ).toBe(false)
  })
})

describe('accepted (implicit)', () => {
  test('accepts yes/on/1/"1"/true/"true"', async () => {
    for (const value of ['yes', 'on', 1, '1', true, 'true']) {
      expect(await builtinRules.accepted!.validate(ctx({ value }))).toBe(true)
    }
  })
  test('rejects everything else, including false and 0', async () => {
    expect(await builtinRules.accepted!.validate(ctx({ value: false }))).toBe(false)
    expect(await builtinRules.accepted!.validate(ctx({ value: 0 }))).toBe(false)
    expect(builtinRules.accepted!.implicit).toBe(true)
  })
})

describe('digits', () => {
  test('matches an exact digit count', async () => {
    expect(await builtinRules.digits!.validate(ctx({ value: '12345', parameters: ['5'] }))).toBe(true)
    expect(await builtinRules.digits!.validate(ctx({ value: '1234', parameters: ['5'] }))).toBe(false)
    expect(await builtinRules.digits!.validate(ctx({ value: 12345, parameters: ['5'] }))).toBe(true)
  })
})

describe('date / before / after', () => {
  test('date accepts a parseable date string, rejects the rest', async () => {
    expect(await builtinRules.date!.validate(ctx({ value: '2026-01-01' }))).toBe(true)
    expect(await builtinRules.date!.validate(ctx({ value: 'not a date' }))).toBe(false)
  })

  test('before/after compare against a literal date parameter', async () => {
    expect(await builtinRules.before!.validate(ctx({ value: '2020-01-01', parameters: ['2025-01-01'] }))).toBe(true)
    expect(await builtinRules.before!.validate(ctx({ value: '2030-01-01', parameters: ['2025-01-01'] }))).toBe(false)
    expect(await builtinRules.after!.validate(ctx({ value: '2030-01-01', parameters: ['2025-01-01'] }))).toBe(true)
  })

  test('date rejects strings that are not recognizably dates, even if Date.parse accepts them', async () => {
    for (const value of ['1', '12', '2026', 'hello 1', 'Infinity']) {
      expect(await builtinRules.date!.validate(ctx({ value })), value).toBe(false)
    }
    for (const value of ['2026-01-01', '2026-01-01T10:00:00Z', '2026-01-01 10:00', '01/05/2026', 'January 5, 2026', '5 Jan 2026']) {
      expect(await builtinRules.date!.validate(ctx({ value })), value).toBe(true)
    }
  })

  test('after:today / before:tomorrow / after:yesterday use local midnight like PHP strtotime', async () => {
    const today = ymd(0)
    expect(await builtinRules.after!.validate(ctx({ value: ymd(1), parameters: ['today'] }))).toBe(true)
    expect(await builtinRules.after!.validate(ctx({ value: today, parameters: ['today'] }))).toBe(false)
    expect(await builtinRules.after!.validate(ctx({ value: ymd(-1), parameters: ['today'] }))).toBe(false)
    expect(await builtinRules.before!.validate(ctx({ value: today, parameters: ['tomorrow'] }))).toBe(true)
    expect(await builtinRules.before!.validate(ctx({ value: ymd(2), parameters: ['tomorrow'] }))).toBe(false)
    expect(await builtinRules.after!.validate(ctx({ value: today, parameters: ['yesterday'] }))).toBe(true)
  })

  test('now and "+N unit" / "-N unit" offsets', async () => {
    expect(await builtinRules.before!.validate(ctx({ value: ymd(-1), parameters: ['now'] }))).toBe(true)
    expect(await builtinRules.after!.validate(ctx({ value: ymd(10), parameters: ['+1 week'] }))).toBe(true)
    expect(await builtinRules.after!.validate(ctx({ value: ymd(3), parameters: ['+1 week'] }))).toBe(false)
    expect(await builtinRules.before!.validate(ctx({ value: ymd(-40), parameters: ['-1 month'] }))).toBe(true)
    expect(await builtinRules.after!.validate(ctx({ value: ymd(2), parameters: ['+2 days'] }))).toBe(false)
  })

  test('a field-reference parameter whose field is missing is no date, as in Laravel (after passes, before fails), not a 500', async () => {
    expect(await builtinRules.after!.validate(ctx({ value: '2025-07-01', parameters: ['starts_at'], data: {} }))).toBe(true)
    expect(await builtinRules.before!.validate(ctx({ value: '2025-07-01', parameters: ['starts_at'], data: {} }))).toBe(false)
  })

  test('an unparseable date parameter that is not a field reference is a developer error: kind "Server", 500', () => {
    for (const param of ['next tuesday please', '2025-13-45', '']) {
      expect(serverError(() => builtinRules.after!.validate(ctx({ value: '2025-07-01', parameters: [param] })))).toMatchObject({
        kind: 'Server',
        status: 500,
      })
    }
  })

  test('before/after can reference another field by name', async () => {
    const data = { starts_at: '2025-06-01' }
    expect(
      await builtinRules.after!.validate(ctx({ value: '2025-07-01', parameters: ['starts_at'], data })),
    ).toBe(true)
  })
})
