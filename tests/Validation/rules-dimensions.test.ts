import { FormUploadedFile } from '@orieljs/http'
import { builtinRules, InvalidRuleParameterError, ValidationFactoryImpl } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'
import { avif, bmp, gif, jpeg, png, SVG_DOCUMENT, text, webpExtended, webpLossless, webpLossy } from './support/headers'

const upload = (name: string, bytes: Uint8Array, type = 'application/octet-stream') => new FormUploadedFile(new File([bytes as Uint8Array<ArrayBuffer>], name, { type }))

const ctx = (value: unknown, parameters: string[]): RuleContext => ({ attribute: 'cover', value, parameters, data: {}, ruleNames: ['dimensions'] })
const passes = (value: unknown, ...parameters: string[]) => builtinRules.dimensions!.validate(ctx(value, parameters))

describe('dimensions reads the pixel size from the image header', () => {
  test('min_width, max_width, min_height, max_height, width and height', async () => {
    const cover = upload('cover.png', png(800, 400))
    expect(await passes(cover, 'min_width=800', 'min_height=400')).toBe(true)
    expect(await passes(cover, 'min_width=801')).toBe(false)
    expect(await passes(cover, 'min_height=401')).toBe(false)
    expect(await passes(cover, 'max_width=800', 'max_height=400')).toBe(true)
    expect(await passes(cover, 'max_width=799')).toBe(false)
    expect(await passes(cover, 'max_height=399')).toBe(false)
    expect(await passes(cover, 'width=800', 'height=400')).toBe(true)
    expect(await passes(cover, 'width=800', 'height=401')).toBe(false)
  })

  test("ratio as 3/2 or 1.5, with Laravel's tolerance of about a pixel", async () => {
    expect(await passes(upload('a.png', png(300, 200)), 'ratio=3/2')).toBe(true)
    expect(await passes(upload('a.png', png(600, 400)), 'ratio=1.5')).toBe(true)
    expect(await passes(upload('a.png', png(300, 201)), 'ratio=3/2')).toBe(false)
    expect(await passes(upload('a.png', png(1366, 768)), 'ratio=16/9')).toBe(true)
    expect(await passes(upload('a.png', png(1920, 1081)), 'ratio=16/9')).toBe(false)
  })

  test('every raster format the image rule accepts', async () => {
    for (const [name, bytes] of [
      ['a.jpg', jpeg(1200, 630, { exifBytes: 4096 })],
      ['a.gif', gif(1200, 630)],
      ['a.webp', webpLossy(1200, 630)],
      ['b.webp', webpLossless(1200, 630)],
      ['c.webp', webpExtended(1200, 630)],
      ['a.avif', avif([[120, 63], [1200, 630]])],
      ['a.bmp', bmp(1200, -630)],
    ] as const) {
      expect(await passes(upload(name, bytes), 'width=1200', 'height=630'), name).toBe(true)
    }
  })

  test('SVG, text, an unreadable header and a value that is not a file fail', async () => {
    expect(await passes(upload('logo.svg', text(SVG_DOCUMENT), 'image/svg+xml'), 'max_width=5000')).toBe(false)
    expect(await passes(upload('cover.png', text('800x400'), 'image/png'), 'min_width=1')).toBe(false)
    expect(await passes(upload('cover.png', png(800, 400).subarray(0, 18), 'image/png'), 'min_width=1')).toBe(false)
    expect(await passes('cover.png', 'min_width=1')).toBe(false)
  })

  test('a constraint Oriel does not know, a bad value or no constraint at all is a developer error', async () => {
    const cover = upload('cover.png', png(800, 400))
    await expect(passes(cover, 'min_widht=800')).rejects.toThrow(InvalidRuleParameterError)
    await expect(passes(cover, 'min_ratio=1')).rejects.toThrow('Validation rule "dimensions" has an invalid parameter "min_ratio=1"')
    await expect(passes(cover, 'min_width=wide')).rejects.toThrow(InvalidRuleParameterError)
    await expect(passes(cover, 'ratio=0')).rejects.toThrow(InvalidRuleParameterError)
    await expect(passes(cover)).rejects.toThrow(InvalidRuleParameterError)
  })
})

describe('through the Validator', () => {
  const validate = async (data: Record<string, unknown>, rules: Record<string, string>, messages: Record<string, string> = {}) => {
    const validator = new ValidationFactoryImpl().make(data, rules, messages)
    await validator.passes()
    return validator.errors().toObject()
  }

  test("a cover upload checked as a blog would, with Laravel's message", async () => {
    const rules = { cover: 'nullable|image|extensions:jpg,jpeg,png,webp|max:2048|dimensions:min_width=800,min_height=400' }
    expect(await validate({ cover: upload('cover.jpg', jpeg(800, 400), 'image/jpeg') }, rules)).toEqual({})
    expect(await validate({ cover: null }, rules)).toEqual({})
    expect(await validate({ cover: upload('cover.jpg', jpeg(799, 400), 'image/jpeg') }, rules)).toEqual({
      cover: ['The cover field has invalid image dimensions.'],
    })
  })

  test('a custom message can name the constraints (:min_width, :ratio, …)', async () => {
    const errors = await validate(
      { cover: upload('cover.png', png(10, 10)) },
      { cover: 'dimensions:min_width=800,ratio=3/2' },
      { 'cover.dimensions': 'At least :min_widthpx wide, :ratio.' },
    )
    expect(errors).toEqual({ cover: ['At least 800px wide, 3/2.'] })
  })
})
