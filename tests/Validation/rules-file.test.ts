import { builtinRules } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'
import { FakeUploadedFile } from './support/FakeUploadedFile'

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'field', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

describe('file', () => {
  test('passes for an uploaded-file-like value, fails for anything else', async () => {
    const upload = new FakeUploadedFile('report.pdf', 'application/pdf', 1024)
    expect(await builtinRules.file!.validate(ctx({ value: upload }))).toBe(true)
    expect(await builtinRules.file!.validate(ctx({ value: 'not-a-file' }))).toBe(false)
    expect(await builtinRules.file!.validate(ctx({ value: undefined }))).toBe(false)
  })
})

describe('image', () => {
  test('passes when the mime type starts with image/', async () => {
    const png = new FakeUploadedFile('photo.png', 'image/png', 2048)
    expect(await builtinRules.image!.validate(ctx({ value: png }))).toBe(true)
  })

  test('also passes by a recognized image extension when the mime type is generic', async () => {
    const svg = new FakeUploadedFile('icon.svg', 'application/octet-stream', 512)
    expect(await builtinRules.image!.validate(ctx({ value: svg }))).toBe(true)
  })

  test('fails for a non-image file', async () => {
    const pdf = new FakeUploadedFile('report.pdf', 'application/pdf', 1024)
    expect(await builtinRules.image!.validate(ctx({ value: pdf }))).toBe(false)
  })
})

describe('mimes', () => {
  test('passes only when the extension is in the allowed list (case-insensitive)', async () => {
    const doc = new FakeUploadedFile('resume.PDF', 'application/pdf', 1024)
    expect(await builtinRules.mimes!.validate(ctx({ value: doc, parameters: ['pdf', 'doc'] }))).toBe(true)
    const txt = new FakeUploadedFile('notes.txt', 'text/plain', 100)
    expect(await builtinRules.mimes!.validate(ctx({ value: txt, parameters: ['pdf', 'doc'] }))).toBe(false)
  })

  test(':values lists the allowed extensions', () => {
    expect(builtinRules.mimes!.replacements!(ctx({ parameters: ['pdf', 'doc'] }))).toEqual({ values: 'pdf, doc' })
  })
})
