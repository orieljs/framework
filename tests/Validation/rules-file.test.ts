import { FormUploadedFile } from '@orieljs/http'
import { builtinRules, ValidationFactoryImpl } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'
import { FakeUploadedFile } from './support/FakeUploadedFile'
import { avif, bmp, gif, jpeg, png, SVG_DOCUMENT, text, webpLossless } from './support/headers'

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'field', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

/** An upload as a request hands it to validation: the client's file name and MIME type, and the bytes. */
const upload = (name: string, type: string, bytes: Uint8Array) => new FormUploadedFile(new File([bytes as Uint8Array<ArrayBuffer>], name, { type }))

const passes = async (rule: string, value: unknown, parameters: string[] = []) => builtinRules[rule]!.validate(ctx({ value, parameters }))

/** A zip archive's first bytes (docx, xlsx and zip files start so): a format the bytes can't name. */
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0x08, 0x00])

describe('file', () => {
  test('passes for an uploaded-file-like value, fails for anything else', async () => {
    const upload = new FakeUploadedFile('report.pdf', 'application/pdf', 1024)
    expect(await builtinRules.file!.validate(ctx({ value: upload }))).toBe(true)
    expect(await builtinRules.file!.validate(ctx({ value: 'not-a-file' }))).toBe(false)
    expect(await builtinRules.file!.validate(ctx({ value: undefined }))).toBe(false)
  })
})

describe('image reads the bytes, not the client file name or MIME type', () => {
  test('passes JPEG, PNG, GIF, WebP, AVIF and BMP', async () => {
    for (const [name, bytes] of [
      ['a.jpg', jpeg(10, 10)],
      ['a.png', png(10, 10)],
      ['a.gif', gif(10, 10)],
      ['a.webp', webpLossless(10, 10)],
      ['a.avif', avif([[10, 10]])],
      ['a.bmp', bmp(10, 10)],
    ] as const) {
      expect(await passes('image', upload(name, 'application/octet-stream', bytes)), name).toBe(true)
    }
  })

  test('an image is an image whatever it is called', async () => {
    expect(await passes('image', upload('cover', '', png(10, 10)))).toBe(true)
    expect(await passes('image', upload('cover.txt', 'text/plain', jpeg(10, 10)))).toBe(true)
  })

  test('rejects SVG (it can carry scripts) unless written image:allow_svg (Laravel 12)', async () => {
    const svg = upload('logo.svg', 'image/svg+xml', text(SVG_DOCUMENT))
    expect(await passes('image', svg)).toBe(false)
    expect(await passes('image', svg, ['allow_svg'])).toBe(true)
    expect(await passes('image', upload('logo.png', 'image/png', text(SVG_DOCUMENT)))).toBe(false)
  })

  test('rejects a renamed non-image: text, HTML, a PDF or unknown bytes sent as photo.png, image/png', async () => {
    for (const bytes of [text('hello'), text('<html><script>alert(1)</script></html>'), text('%PDF-1.7\n'), ZIP, new Uint8Array(64)]) {
      expect(await passes('image', upload('photo.png', 'image/png', bytes))).toBe(false)
      expect(await passes('image', upload('photo.png', 'image/png', bytes), ['allow_svg'])).toBe(false)
    }
  })

  test("rejects a real image named like a PHP script (Laravel's PHP upload guard)", async () => {
    expect(await passes('image', upload('shell.php', 'image/png', png(10, 10)))).toBe(false)
    expect(await passes('image', upload('shell.PHTML', 'image/png', png(10, 10)))).toBe(false)
  })

  test('fails for a value that is not a file', async () => {
    expect(await passes('image', 'photo.png')).toBe(false)
  })
})

describe('mimes compares the type the bytes show', () => {
  test('a PNG named photo.jpg fails mimes:jpg and passes mimes:png; jpg and jpeg are one', async () => {
    const disguised = upload('photo.jpg', 'image/jpeg', png(10, 10))
    expect(await passes('mimes', disguised, ['jpg'])).toBe(false)
    expect(await passes('mimes', disguised, ['png'])).toBe(true)
    expect(await passes('mimes', upload('photo.jpeg', 'image/jpeg', jpeg(10, 10)), ['jpg'])).toBe(true)
    expect(await passes('mimes', upload('photo.jpg', 'image/jpeg', jpeg(10, 10)), ['JPEG'])).toBe(true)
  })

  test('an SVG passes only a list that names svg', async () => {
    expect(await passes('mimes', upload('logo.png', 'image/png', text(SVG_DOCUMENT)), ['png', 'jpg'])).toBe(false)
    expect(await passes('mimes', upload('logo.svg', 'image/svg+xml', text(SVG_DOCUMENT)), ['svg'])).toBe(true)
  })

  test('plain text passes txt whatever its name, and a text format by its name (csv, json, …)', async () => {
    const csv = text('name,email\nAnn,ann@example.com\n')
    expect(await passes('mimes', upload('notes.md', 'text/markdown', csv), ['txt'])).toBe(true)
    expect(await passes('mimes', upload('people.csv', 'text/csv', csv), ['csv'])).toBe(true)
    expect(await passes('mimes', upload('people.CSV', 'application/vnd.ms-excel', csv), ['csv', 'xlsx'])).toBe(true)
    expect(await passes('mimes', upload('people.csv', 'text/csv', csv), ['pdf'])).toBe(false)
    expect(await passes('mimes', upload('people.png', 'image/png', csv), ['png'])).toBe(false)
  })

  test('markup and binary bytes never pass as a text format', async () => {
    expect(await passes('mimes', upload('people.csv', 'text/csv', text('<html><script>alert(1)</script>')), ['csv', 'txt'])).toBe(false)
    expect(await passes('mimes', upload('people.csv', 'text/csv', ZIP), ['csv'])).toBe(false)
    expect(await passes('mimes', upload('notes.txt', 'text/plain', new Uint8Array(16)), ['txt'])).toBe(false)
  })

  test('bytes Oriel cannot name are judged by the file name, but never as a format Oriel recognises', async () => {
    expect(await passes('mimes', upload('report.docx', 'application/octet-stream', ZIP), ['docx', 'pdf'])).toBe(true)
    expect(await passes('mimes', upload('report.docx', 'application/octet-stream', ZIP), ['pdf'])).toBe(false)
    expect(await passes('mimes', upload('report.pdf', 'application/pdf', ZIP), ['pdf'])).toBe(false)
    expect(await passes('mimes', upload('report.pdf', 'application/pdf', new Uint8Array(64)), ['pdf'])).toBe(false)
    expect(await passes('mimes', upload('photo.png', 'image/png', ZIP), ['png'])).toBe(false)
    expect(await passes('mimes', upload('report.pdf', 'application/pdf', text('%PDF-1.4\n')), ['pdf'])).toBe(true)
  })

  test('an empty file, a PHP script name and a value that is not a file fail', async () => {
    expect(await passes('mimes', upload('report.docx', 'application/octet-stream', new Uint8Array()), ['docx'])).toBe(false)
    expect(await passes('mimes', upload('shell.php', 'text/plain', text('<?php echo 1;')), ['txt', 'html', 'xml'])).toBe(false)
    expect(await passes('mimes', upload('notes.php', 'text/plain', text('plain words')), ['php', 'txt'])).toBe(true)
    expect(await passes('mimes', 'photo.png', ['png'])).toBe(false)
  })

  test(':values lists the allowed extensions', () => {
    expect(builtinRules.mimes!.replacements!(ctx({ parameters: ['pdf', 'doc'] }))).toEqual({ values: 'pdf, doc' })
  })
})

describe('mimetypes compares the detected MIME type, with type/* wildcards', () => {
  test('the detected type, not the one the client sent', async () => {
    const photo = upload('photo.png', 'image/png', png(10, 10))
    expect(await passes('mimetypes', photo, ['image/png'])).toBe(true)
    expect(await passes('mimetypes', photo, ['image/*'])).toBe(true)
    expect(await passes('mimetypes', photo, ['image/jpeg', 'application/pdf'])).toBe(false)
    const disguised = upload('photo.png', 'image/png', text('hello'))
    expect(await passes('mimetypes', disguised, ['image/png', 'image/*'])).toBe(false)
    expect(await passes('mimetypes', disguised, ['text/plain'])).toBe(true)
    const docx = upload('report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ZIP)
    expect(await passes('mimetypes', docx, ['application/octet-stream'])).toBe(true)
  })

  test('image/* includes SVG, as in Laravel; image is the rule for photos', async () => {
    const svg = upload('logo.svg', 'image/svg+xml', text(SVG_DOCUMENT))
    expect(await passes('mimetypes', svg, ['image/*'])).toBe(true)
    expect(await passes('image', svg)).toBe(false)
  })

  test('a PHP script name fails unless php is listed; :values lists the types', async () => {
    expect(await passes('mimetypes', upload('shell.php', 'image/png', png(10, 10)), ['image/png'])).toBe(false)
    expect(builtinRules.mimetypes!.replacements!(ctx({ parameters: ['image/png', 'image/webp'] }))).toEqual({ values: 'image/png, image/webp' })
  })
})

describe("extensions compares the client file name's extension, case-insensitively (Laravel 11)", () => {
  test('the name only', async () => {
    expect(await passes('extensions', upload('Cover.JPG', 'image/jpeg', jpeg(10, 10)), ['jpg', 'png'])).toBe(true)
    expect(await passes('extensions', upload('cover.jpg', 'image/jpeg', png(10, 10)), ['jpg'])).toBe(true)
    expect(await passes('extensions', upload('cover.gif', 'image/gif', gif(10, 10)), ['jpg', 'png'])).toBe(false)
    expect(await passes('extensions', upload('cover', 'image/jpeg', jpeg(10, 10)), ['jpg'])).toBe(false)
    expect(await passes('extensions', upload('cover.jpg', 'image/jpeg', jpeg(10, 10)), ['JPG'])).toBe(true)
  })

  test('a PHP script name fails unless php is listed; a non-file fails; :values lists the extensions', async () => {
    expect(await passes('extensions', upload('shell.php', 'text/plain', text('x')), ['php'])).toBe(true)
    expect(await passes('extensions', upload('shell.phar', 'text/plain', text('x')), ['phar'])).toBe(false)
    expect(await passes('extensions', 'cover.jpg', ['jpg'])).toBe(false)
    expect(builtinRules.extensions!.replacements!(ctx({ parameters: ['jpg', 'png'] }))).toEqual({ values: 'jpg, png' })
  })
})

describe('through the Validator', () => {
  const validate = async (data: Record<string, unknown>, rules: Record<string, string>) => {
    const validator = new ValidationFactoryImpl().make(data, rules)
    await validator.passes()
    return validator.errors().toObject()
  }

  test("an SVG or a text file disguised as a photo fails image and mimes with Laravel's messages", async () => {
    const rules = { cover: 'required|image|mimes:jpg,png' }
    const expected = { cover: ['The cover field must be an image.', 'The cover field must be a file of type: jpg, png.'] }
    expect(await validate({ cover: upload('cover.png', 'image/png', text(SVG_DOCUMENT)) }, rules)).toEqual(expected)
    expect(await validate({ cover: upload('cover.jpg', 'image/jpeg', text('<?php system($_GET["c"]);')) }, rules)).toEqual(expected)
    expect(await validate({ cover: upload('cover.jpg', 'image/jpeg', jpeg(10, 10)) }, rules)).toEqual({})
  })

  test("mimetypes' and extensions' messages", async () => {
    expect(await validate({ doc: upload('a.gif', 'image/gif', gif(1, 1)) }, { doc: 'mimetypes:image/png,image/jpeg|extensions:jpg,png' })).toEqual({
      doc: ['The doc field must be a file of type: image/png, image/jpeg.', 'The doc field must have one of the following extensions: jpg, png.'],
    })
  })

  test('the bytes are read once, however many file rules the field has', async () => {
    const photo = new FakeUploadedFile('photo.png', 'image/png', 100, png(10, 10))
    expect(await validate({ photo }, { photo: 'image|mimes:png|mimetypes:image/png' })).toEqual({})
    expect(photo.reads).toBe(1)
  })
})
