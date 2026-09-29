import { builtinRules } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'
import { FakeUploadedFile } from './support/FakeUploadedFile'

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'field', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

describe('max — polymorphic on string/numeric/array/file', () => {
  test('string: counts characters', async () => {
    expect(await builtinRules.max!.validate(ctx({ value: 'hello', parameters: ['5'], ruleNames: ['max'] }))).toBe(true)
    expect(await builtinRules.max!.validate(ctx({ value: 'hello!', parameters: ['5'], ruleNames: ['max'] }))).toBe(false)
    expect(builtinRules.max!.messageKey(ctx({ value: 'x', parameters: ['5'], ruleNames: ['max'] }))).toBe('max.string')
  })

  test('numeric: compares the number itself', async () => {
    const names = ['max', 'numeric']
    expect(await builtinRules.max!.validate(ctx({ value: 5, parameters: ['5'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.max!.validate(ctx({ value: 6, parameters: ['5'], ruleNames: names }))).toBe(false)
    expect(builtinRules.max!.messageKey(ctx({ value: 5, parameters: ['5'], ruleNames: names }))).toBe('max.numeric')
  })

  test('array: counts items', async () => {
    const names = ['max', 'array']
    expect(await builtinRules.max!.validate(ctx({ value: [1, 2], parameters: ['2'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.max!.validate(ctx({ value: [1, 2, 3], parameters: ['2'], ruleNames: names }))).toBe(false)
  })

  test('file: compares fractional kilobytes', async () => {
    const file = { clientName: 'a.png', mimeType: 'image/png', size: 3 * 1024, extension: () => 'png', arrayBuffer: async () => new ArrayBuffer(0) }
    const names = ['max', 'file']
    expect(await builtinRules.max!.validate(ctx({ value: file, parameters: ['3'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.max!.validate(ctx({ value: file, parameters: ['2'], ruleNames: names }))).toBe(false)
  })

  test('the :max placeholder is available as a replacement', () => {
    expect(builtinRules.max!.replacements!(ctx({ value: 1, parameters: ['10'], ruleNames: ['max'] }))).toEqual({ max: '10' })
  })
})

describe('min', () => {
  test('string: at least N characters', async () => {
    expect(await builtinRules.min!.validate(ctx({ value: 'hello', parameters: ['5'], ruleNames: ['min'] }))).toBe(true)
    expect(await builtinRules.min!.validate(ctx({ value: 'hi', parameters: ['5'], ruleNames: ['min'] }))).toBe(false)
  })
})

describe('between', () => {
  test('string: character count within [min, max] inclusive', async () => {
    const names = ['between']
    expect(await builtinRules.between!.validate(ctx({ value: 'hello', parameters: ['3', '5'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.between!.validate(ctx({ value: 'hi', parameters: ['3', '5'], ruleNames: names }))).toBe(false)
    expect(builtinRules.between!.messageKey(ctx({ value: 'hi', parameters: ['3', '5'], ruleNames: names }))).toBe(
      'between.string',
    )
  })

  test('numeric: value within [min, max] inclusive', async () => {
    const names = ['between', 'numeric']
    expect(await builtinRules.between!.validate(ctx({ value: 5, parameters: ['1', '10'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.between!.validate(ctx({ value: 15, parameters: ['1', '10'], ruleNames: names }))).toBe(false)
  })
})

describe('size', () => {
  test('string: an exact character count', async () => {
    const names = ['size']
    expect(await builtinRules.size!.validate(ctx({ value: 'abc', parameters: ['3'], ruleNames: names }))).toBe(true)
    expect(await builtinRules.size!.validate(ctx({ value: 'ab', parameters: ['3'], ruleNames: names }))).toBe(false)
  })

  test('array: an exact item count', async () => {
    const names = ['size', 'array']
    expect(await builtinRules.size!.validate(ctx({ value: [1, 2, 3], parameters: ['3'], ruleNames: names }))).toBe(true)
  })
})

describe('size without a type rule (Laravel getSize)', () => {
  test('arrays always count items and use the array message', async () => {
    const c = ctx({ value: [1, 2, 3], parameters: ['2'], ruleNames: ['max'] })
    expect(await builtinRules.max!.validate(c)).toBe(false)
    expect(builtinRules.max!.messageKey(c)).toBe('max.array')
    expect(await builtinRules.size!.validate(ctx({ value: [1, 2, 3], parameters: ['3'], ruleNames: ['size'] }))).toBe(true)
  })

  test('a plain object counts its keys (a PHP associative array)', async () => {
    const c = ctx({ value: { a: 1, b: 2 }, parameters: ['2'], ruleNames: ['size'] })
    expect(await builtinRules.size!.validate(c)).toBe(true)
    expect(builtinRules.size!.messageKey(c)).toBe('size.array')
  })

  test('a number without numeric/integer is measured by its string length', async () => {
    const c = ctx({ value: 12345, parameters: ['3'], ruleNames: ['max'] })
    expect(await builtinRules.max!.validate(c)).toBe(false)
    expect(builtinRules.max!.messageKey(c)).toBe('max.string')
    expect(await builtinRules.max!.validate(ctx({ value: 500, parameters: ['3'], ruleNames: ['max'] }))).toBe(true)
  })

  test('a numeric string under numeric/integer compares the number', async () => {
    expect(await builtinRules.max!.validate(ctx({ value: '10', parameters: ['5'], ruleNames: ['max', 'integer'] }))).toBe(false)
    expect(await builtinRules.min!.validate(ctx({ value: '10', parameters: ['5'], ruleNames: ['min', 'numeric'] }))).toBe(true)
  })
})

describe('size on the file branch', () => {
  const file = new FakeUploadedFile('a.png', 'image/png', 3 * 1024)

  test('min/between/size compare kilobytes under file or image', async () => {
    for (const typeRule of ['file', 'image']) {
      const names = ['min', 'between', 'size', typeRule]
      expect(await builtinRules.min!.validate(ctx({ value: file, parameters: ['2'], ruleNames: names }))).toBe(true)
      expect(await builtinRules.min!.validate(ctx({ value: file, parameters: ['4'], ruleNames: names }))).toBe(false)
      expect(await builtinRules.between!.validate(ctx({ value: file, parameters: ['1', '3'], ruleNames: names }))).toBe(true)
      expect(await builtinRules.between!.validate(ctx({ value: file, parameters: ['4', '9'], ruleNames: names }))).toBe(false)
      expect(await builtinRules.size!.validate(ctx({ value: file, parameters: ['3'], ruleNames: names }))).toBe(true)
      expect(builtinRules.min!.messageKey(ctx({ value: file, parameters: ['2'], ruleNames: names }))).toBe('min.file')
    }
  })

  test('an uploaded file is measured in kilobytes even without a file rule', async () => {
    const c = ctx({ value: file, parameters: ['2'], ruleNames: ['max'] })
    expect(await builtinRules.max!.validate(c)).toBe(false)
    expect(builtinRules.max!.messageKey(c)).toBe('max.file')
  })

  test('a non-file value under file/image fails the size rule instead of measuring 0', async () => {
    for (const typeRule of ['file', 'image']) {
      const c = ctx({ value: 'not a file', parameters: ['100'], ruleNames: ['max', typeRule] })
      expect(await builtinRules.max!.validate(c)).toBe(false)
      expect(builtinRules.max!.messageKey(c)).toBe('max.file')
      expect(await builtinRules.min!.validate(ctx({ value: 'x', parameters: ['0'], ruleNames: ['min', typeRule] }))).toBe(false)
    }
  })
})

describe('in / not_in', () => {
  test('in passes only for a listed value (stringified comparison)', async () => {
    expect(await builtinRules.in!.validate(ctx({ value: 'admin', parameters: ['admin', 'editor'] }))).toBe(true)
    expect(await builtinRules.in!.validate(ctx({ value: 5, parameters: ['5', '6'] }))).toBe(true)
    expect(await builtinRules.in!.validate(ctx({ value: 'guest', parameters: ['admin', 'editor'] }))).toBe(false)
  })

  test('not_in passes only for a value that is NOT listed', async () => {
    expect(await builtinRules.not_in!.validate(ctx({ value: 'guest', parameters: ['admin', 'editor'] }))).toBe(true)
    expect(await builtinRules.not_in!.validate(ctx({ value: 'admin', parameters: ['admin', 'editor'] }))).toBe(false)
  })
})
