import { FormUploadedFile } from '@orieljs/http'
import { FakeFile } from '@orieljs/testing'
import { ValidationFactoryImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

/** The validation errors for one uploaded fake, as a request would hand it over. */
async function errors(file: File, rules: string): Promise<string[]> {
  const validator = new ValidationFactoryImpl().make({ upload: new FormUploadedFile(file) }, { upload: rules })
  await validator.passes()
  return validator.errors().toObject().upload ?? []
}

describe('FakeFile.image() writes a real image in the format its name asks for', () => {
  test.each([
    ['cover.png', 'png', 'image/png'],
    ['cover.jpg', 'jpg', 'image/jpeg'],
    ['cover.JPEG', 'jpeg', 'image/jpeg'],
    ['cover.gif', 'gif', 'image/gif'],
    ['cover.webp', 'webp', 'image/webp'],
    ['cover.bmp', 'bmp', 'image/bmp'],
  ])('%s passes image, mimes:%s and dimensions, typed %s', async (name, extension, type) => {
    const file = FakeFile.image(name, 800, 400)
    expect(file.name).toBe(name)
    expect(file.type).toBe(type)
    expect(await errors(file, `image|mimes:${extension}|mimetypes:${type}|dimensions:width=800,height=400`)).toEqual([])
    expect(await errors(file, 'dimensions:min_width=801')).toEqual(['The upload field has invalid image dimensions.'])
  })

  test('any other name gets a JPEG, as Laravel\'s fakes do', async () => {
    const file = FakeFile.image('photo.heic', 30, 20)
    expect(await errors(file, 'image|mimes:jpg|dimensions:width=30,height=20')).toEqual([])
  })

  test('10 × 10 by default, and large sizes stay small files', async () => {
    expect(await errors(FakeFile.image('a.webp'), 'dimensions:width=10,height=10')).toEqual([])
    const large = FakeFile.image('large.jpg', 4000, 3000)
    expect(large.size).toBeLessThan(100 * 1024)
    expect(await errors(large, 'image|max:2048|dimensions:width=4000,height=3000')).toEqual([])
    expect((FakeFile.image('large.gif', 2000, 2000)).size).toBeLessThan(100 * 1024)
  })

  test('the PNG is the one it always was: signature, IHDR with the size', async () => {
    const bytes = new Uint8Array(await FakeFile.image('avatar.png', 3, 2).arrayBuffer())
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(bytes.buffer)
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([3, 2])
  })
})

describe("FakeFile.create() starts like the type it names, so mimes judges it by its name as Laravel's fakes are", () => {
  test('a PDF, a text file, a CSV and a docx pass mimes for their names, at the size asked for', async () => {
    const pdf = FakeFile.create('document.pdf', 100)
    expect(pdf.size).toBe(100 * 1024)
    expect(pdf.type).toBe('application/pdf')
    expect(await errors(pdf, 'mimes:pdf|max:100')).toEqual([])
    expect(await errors(pdf, 'image')).toEqual(['The upload field must be an image.'])
    expect(await errors(FakeFile.create('notes.txt', 1), 'mimes:txt')).toEqual([])
    expect(await errors(FakeFile.create('people.csv', 1), 'mimes:csv')).toEqual([])
    expect(await errors(FakeFile.create('report.docx', 1), 'mimes:docx')).toEqual([])
    expect(await errors(FakeFile.create('archive.zip', 1), 'mimes:pdf')).toEqual(['The upload field must be a file of type: pdf.'])
  })

  test('a name that is only an extension is typed by it, as pathinfo() reads it', async () => {
    expect(FakeFile.create('.pdf').type).toBe('application/pdf')
    expect(await errors(FakeFile.create('.pdf'), 'mimes:pdf')).toEqual([])
  })

  test('an image name gives an image with no readable size, as a Laravel fake made with create()', async () => {
    const avatar = FakeFile.create('avatar.jpg', 20)
    expect(await errors(avatar, 'image|mimes:jpg')).toEqual([])
    expect(await errors(avatar, 'dimensions:min_width=1')).toEqual(['The upload field has invalid image dimensions.'])
  })

  test('an SVG name gives an SVG: image rejects it unless allow_svg', async () => {
    const logo = FakeFile.create('logo.svg', 1)
    expect(await errors(logo, 'image')).toEqual(['The upload field must be an image.'])
    expect(await errors(logo, 'image:allow_svg|mimes:svg')).toEqual([])
  })

  test('an explicit MIME type decides the content; a size below the leading bytes keeps just them', async () => {
    const pdf = FakeFile.create('upload.bin', 0, 'application/pdf')
    expect(pdf.type).toBe('application/pdf')
    expect(new TextDecoder().decode(await pdf.arrayBuffer())).toBe('%PDF-1.4\n')
    expect(await errors(pdf, 'mimes:pdf|mimetypes:application/pdf')).toEqual([])
    expect(FakeFile.create('x.bin', 0, 'application/x-custom').size).toBe(1)
  })

  test('a file only its name can type is never empty, so mimes passes it at the default size', async () => {
    expect(await errors(FakeFile.create('report.docx'), 'mimes:docx')).toEqual([])
    expect(await errors(FakeFile.create('archive.zip'), 'mimes:zip')).toEqual([])
    expect(await errors(FakeFile.create('song.mp3'), 'mimes:mp3')).toEqual([])
  })

  test.each([
    ['scan.bmp', 'image|mimes:bmp', 'image/bmp'],
    ['photo.avif', 'image|mimes:avif', 'image/avif'],
    ['feed.xml', 'mimes:xml|mimetypes:text/xml', 'text/xml'],
    ['page.htm', 'mimes:htm|mimetypes:text/html', 'text/html'],
    ['notes.md', 'mimes:md', 'text/markdown'],
    ['data.tsv', 'mimes:tsv', 'text/tab-separated-values'],
    ['notes.text', 'mimes:text', 'text/plain'],
  ])('%s starts like its format and passes %s, typed %s', async (name, rules, type) => {
    const file = FakeFile.create(name, 1)
    expect(file.type.split(';')[0]).toBe(type) // Bun's File adds ;charset=utf-8 to text/plain and text/html
    expect(await errors(file, rules)).toEqual([])
  })
})
