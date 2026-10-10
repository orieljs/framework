import { FormUploadedFile, IncomingRequest } from '@orieljs/http'
import { FileType } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])

const file = (bytes: Uint8Array | string, name: string, type: string) =>
  new File([typeof bytes === 'string' ? bytes : (bytes as Uint8Array<ArrayBuffer>)], name, { type })

/** The upload as a multipart request hands it over. */
async function uploaded(upload: File): Promise<FormUploadedFile> {
  const form = new FormData()
  form.append('cover', upload)
  const request = await new IncomingRequest(new Request('http://localhost/posts', { method: 'POST', body: form })).load()
  return request.file('cover') as FormUploadedFile
}

describe("a stored upload is named by the type its bytes show (Laravel's guessExtension())", () => {
  test('a PNG named cover.jpg and sent as text/html is stored as .png', async () => {
    const cover = await uploaded(file(PNG, 'cover.jpg', 'text/html'))
    expect(cover.extension()).toBe('png')
    expect(cover.hashName()).toMatch(/^[A-Za-z0-9]{40}\.png$/)
  })

  test('markup is named as the markup it is, whatever it claims', async () => {
    expect((await uploaded(file('<svg xmlns="http://www.w3.org/2000/svg"/>', 'logo.png', 'image/png'))).extension()).toBe('svg')
    expect((await uploaded(file('<html><script>alert(1)</script></html>', 'notes.txt', 'text/plain'))).extension()).toBe('html')
  })

  test('text and unreadable bytes keep the name they claim, unless it names a format their bytes would have shown', async () => {
    expect((await uploaded(file('a,b\n1,2\n', 'people.csv', 'text/csv'))).extension()).toBe('csv')
    expect((await uploaded(file('hello <script>alert(1)</script>', 'page.html', 'text/html'))).extension()).toBe('txt')
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])
    expect((await uploaded(file(zip, 'report.docx', 'application/octet-stream'))).extension()).toBe('docx')
    expect((await uploaded(file(zip, 'page.svg', 'image/svg+xml'))).extension()).toBe('')
    expect((await uploaded(file(zip, 'page.svg', 'image/svg+xml'))).hashName()).toMatch(/^[A-Za-z0-9]{40}$/)
  })

  test('a file built directly, without reading its bytes, keeps the client-based guess', () => {
    const direct = new FormUploadedFile(file(PNG, 'cover.jpg', 'text/html'))
    expect(direct.extension()).toBe('html')
  })

  test('a file built directly keeps its claim only as a plain extension, the name putFile() writes', () => {
    const spaced = new FormUploadedFile(new File(['<html></html>'], 'a.html '))
    expect(spaced.extension()).toBe('')
    expect(spaced.hashName()).toMatch(/^[A-Za-z0-9]{40}$/)
    expect(new FormUploadedFile(new File(['<html></html>'], 'a.html')).extension()).toBe('html')
  })
})

/** The extension an upload claiming `name` gets, and its hashName() with the random part masked. */
async function storedAs(bytes: Uint8Array | string, name: string): Promise<[string, string]> {
  const upload = await uploaded(file(bytes, name, 'application/octet-stream'))
  return [upload.extension(), upload.hashName().replace(/^[A-Za-z0-9]{40}/, '<hash>')]
}

/** Valid XML (DEL is a legal XML 1.0 character) that the bytes can't name, with script a browser would run. */
const XML_WITH_DEL = '<?xml version="1.0"?><rss xmlns:x="http://www.w3.org/1999/xhtml"><x:script>alert(1)</x:script>\u007f</rss>'
const TEXT_WITH_SCRIPT = 'hello <script>alert(1)</script>'
const RENDERED_NAMES = ['page.html', 'page.htm', 'page.xhtml', 'page.svg', 'page.js', 'page.rss', 'page.atom', 'page.mathml', 'page.html ', 'PAGE.HTML']

describe('a stored upload never takes an extension a browser renders from its claim', () => {
  test.each(RENDERED_NAMES)('unreadable bytes named %j are stored without an extension', async (name) => {
    expect(await storedAs(XML_WITH_DEL, name)).toEqual(['', '<hash>'])
  })

  test.each(RENDERED_NAMES)('plain text named %j is stored as .txt', async (name) => {
    expect(await storedAs(TEXT_WITH_SCRIPT, name)).toEqual(['txt', '<hash>.txt'])
  })

  test('a name with no extension: plain text is stored as .txt, unreadable bytes without one', async () => {
    expect(await storedAs('hello', 'README')).toEqual(['txt', '<hash>.txt'])
    expect(await storedAs(XML_WITH_DEL, 'feed')).toEqual(['', '<hash>'])
  })
})

/** HTML whose only binary byte, a NUL, is at `offset`. */
function htmlWithNulAt(offset: number): Uint8Array {
  const bytes = new TextEncoder().encode('<html><script>alert(1)</script>'.padEnd(offset + 1, ' '))
  bytes[offset] = 0
  return bytes
}

describe('a stored upload is named from the same leading bytes validation reads', () => {
  test('a NUL inside the window makes HTML unknown bytes for both; one just past it leaves HTML for both', async () => {
    const inside = htmlWithNulAt(FileType.SNIFF_BYTES - 1)
    expect(FileType.detectFileType(inside)).toBe(FileType.UNKNOWN)
    expect(await storedAs(inside, 'page.html')).toEqual(['', '<hash>'])
    const past = htmlWithNulAt(FileType.SNIFF_BYTES)
    expect(FileType.detectFileType(past)).toBe(FileType.HTML)
    expect(await storedAs(past, 'page.html')).toEqual(['html', '<hash>.html'])
  })
})
