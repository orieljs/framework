import { FileType } from '@orieljs/support'
import { describe, expect, test } from 'vitest'
import { avif, bmp, gif, jpeg, png, SVG_DOCUMENT, text, webpExtended, webpLossless, webpLossy } from './support/headers'

const { detectFileType } = FileType
const mime = (bytes: Uint8Array) => detectFileType(bytes).mime

describe('detectFileType() reads the leading bytes', () => {
  test('the raster formats image accepts, each with its extensions', () => {
    expect(detectFileType(jpeg(10, 10))).toEqual({ mime: 'image/jpeg', extensions: ['jpg', 'jpeg'] })
    expect(detectFileType(png(10, 10))).toEqual({ mime: 'image/png', extensions: ['png'] })
    expect(detectFileType(gif(10, 10))).toEqual({ mime: 'image/gif', extensions: ['gif'] })
    expect(mime(gif(10, 10, '87a'))).toBe('image/gif')
    for (const webp of [webpLossy(10, 10), webpLossless(10, 10), webpExtended(10, 10)]) {
      expect(detectFileType(webp)).toEqual({ mime: 'image/webp', extensions: ['webp'] })
    }
    expect(detectFileType(avif([[10, 10]]))).toEqual({ mime: 'image/avif', extensions: ['avif'] })
    expect(mime(avif([[10, 10]], ['mif1', 'avif']))).toBe('image/avif')
    expect(mime(avif([[10, 10]], ['avis', 'msf1']))).toBe('image/avif')
    expect(detectFileType(bmp(10, 10))).toEqual({ mime: 'image/bmp', extensions: ['bmp'] })
    expect(mime(bmp(10, 10, 'core'))).toBe('image/bmp')
  })

  test('look-alikes are not those formats', () => {
    expect(mime(avif([[10, 10]], ['heic', 'mif1', 'heic']))).toBe('application/octet-stream')
    expect(mime(text('BM is how this line starts'))).toBe('text/plain')
    expect(mime(text('GIF89 is almost a header'))).toBe('text/plain')
    expect(mime(new Uint8Array([0xff, 0xd8, 0x00]))).toBe('application/octet-stream')
    expect(mime(text('RIFF....AVI LIST'))).toBe('text/plain')
  })

  test('an ftyp box is searched for its brands in its first KiB only, whatever size it claims', () => {
    const huge = new Uint8Array(1028)
    huge.set([0xff, 0xff, 0xff, 0xff], 0)
    huge.set(text('ftypheic'), 4)
    huge.set(text('avif'), 1024)
    expect(mime(huge)).toBe('application/octet-stream')
  })

  test('SVG by its root element, after any XML declaration, comments and doctype', () => {
    expect(detectFileType(text(SVG_DOCUMENT))).toEqual({ mime: 'image/svg+xml', extensions: ['svg'] })
    expect(mime(text('\uFEFF  <svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml')
    expect(mime(text('<SVG></SVG>'))).toBe('image/svg+xml')
    expect(mime(text('<!DOCTYPE svg [ <!ENTITY a "b"> ]>\n<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml')
  })

  test("an Illustrator-style SVG: an XML declaration, a comment and a doctype with an internal subset", () => {
    const illustrator = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->',
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [',
      '\t<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">',
      '\t<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">',
      ']>',
      '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:x="&ns_extend;" viewBox="0 0 10 10"><text>[1]</text></svg>',
    ].join('\n')
    expect(mime(text(illustrator))).toBe('image/svg+xml')
    expect(mime(text('<!DOCTYPE svg>\n<svg xmlns="http://www.w3.org/2000/svg"><text>[1]</text></svg>'))).toBe('image/svg+xml')
  })

  test('the root element is looked for after at most 64 prolog items; past that, markup is HTML, or XML after a declaration', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    expect(mime(text('<!---->'.repeat(64) + svg))).toBe('image/svg+xml')
    expect(mime(text('<!---->'.repeat(65) + svg))).toBe('text/html')
    expect(mime(text('<!doctype a>\n'.repeat(64) + svg))).toBe('image/svg+xml')
    expect(mime(text('<!doctype a>\n'.repeat(65) + svg))).toBe('text/html')
    expect(mime(text('<?xml version="1.0"?>' + '<?pi?>'.repeat(63) + svg))).toBe('image/svg+xml')
    expect(mime(text('<?xml version="1.0"?>' + '<?pi?>'.repeat(64) + svg))).toBe('text/xml')
  })

  test('other markup is HTML or XML, never plain text', () => {
    expect(detectFileType(text('<!doctype html><html><body>hi</body></html>'))).toEqual({ mime: 'text/html', extensions: ['html', 'htm'] })
    expect(mime(text('<script>alert(1)</script>'))).toBe('text/html')
    expect(mime(text('  <p>a, b, c</p>'))).toBe('text/html')
    expect(detectFileType(text('<?xml version="1.0"?><feed/>'))).toEqual({ mime: 'text/xml', extensions: ['xml'] })
  })

  test('PDF by its %PDF- header', () => {
    expect(detectFileType(text('%PDF-1.7\n%âãÏÓ\n1 0 obj'))).toEqual({ mime: 'application/pdf', extensions: ['pdf'] })
  })

  test('text without binary bytes is text/plain, whatever its encoding (UTF-8, Latin-1)', () => {
    expect(detectFileType(text('name,email\nAnn,ann@example.com\n'))).toEqual({ mime: 'text/plain', extensions: ['txt'] })
    expect(mime(text('tab\tseparated\r\nwith a form feed\f and an escape \u001b[0m'))).toBe('text/plain')
    expect(mime(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]))).toBe('text/plain') // "café" in Latin-1
  })

  test('every byte is text except the control bytes other than BEL…CR and ESC, and DEL', () => {
    const textControls = new Set([0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b])
    for (let byte = 0; byte < 256; byte++) {
      const binary = (byte < 0x20 && !textControls.has(byte)) || byte === 0x7f
      expect(mime(new Uint8Array([0x61, byte, 0x61])), `byte 0x${byte.toString(16)}`).toBe(binary ? 'application/octet-stream' : 'text/plain')
    }
  })

  test('binary bytes count only in the first FileType.SNIFF_BYTES', () => {
    const bytes = new Uint8Array(FileType.SNIFF_BYTES + 1).fill(0x61)
    bytes[FileType.SNIFF_BYTES] = 0
    expect(mime(bytes)).toBe('text/plain')
    bytes[FileType.SNIFF_BYTES - 1] = 0
    expect(mime(bytes)).toBe('application/octet-stream')
  })

  test('anything else is application/octet-stream, and no bytes at all is application/x-empty', () => {
    expect(detectFileType(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]))).toEqual({ mime: 'application/octet-stream', extensions: [] })
    expect(mime(new Uint8Array(1024))).toBe('application/octet-stream')
    expect(mime(text('almost text\u0000'))).toBe('application/octet-stream')
    expect(detectFileType(new Uint8Array())).toEqual({ mime: 'application/x-empty', extensions: [] })
  })
})

describe('the detected types', () => {
  test('are frozen, their extensions too, since they are shared and compared by identity', () => {
    const { JPEG, PNG, GIF, WEBP, AVIF, BMP, SVG, PDF, HTML, XML, TEXT, UNKNOWN, EMPTY } = FileType
    for (const type of [JPEG, PNG, GIF, WEBP, AVIF, BMP, SVG, PDF, HTML, XML, TEXT, UNKNOWN, EMPTY]) {
      expect(Object.isFrozen(type), type.mime).toBe(true)
      expect(Object.isFrozen(type.extensions), type.mime).toBe(true)
    }
    expect(() => (TEXT.extensions as string[]).push('html')).toThrow(TypeError)
    expect(TEXT.extensions).toEqual(['txt'])
  })
})
