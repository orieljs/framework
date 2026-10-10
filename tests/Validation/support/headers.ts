/**
 * The leading bytes of each image format, as small as the content detector and the dimension reader need. They are
 * headers, not decodable images: a format's own fields (sizes, markers, boxes) are real, the pixel data is absent.
 */

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0))
const u16be = (n: number): number[] => [(n >>> 8) & 0xff, n & 0xff]
const u16le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff]
const u24le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff]
const u32be = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const u32le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
const bytes = (...parts: number[][]): Uint8Array => new Uint8Array(parts.flat())

/** PNG: the signature and an IHDR chunk. */
export const png = (width: number, height: number): Uint8Array =>
  bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], u32be(13), ascii('IHDR'), u32be(width), u32be(height), [8, 2, 0, 0, 0], u32be(0))

/** JPEG: SOI, a JFIF APP0, an optional APP1 of `exifBytes` (EXIF comes before the frame header), then a SOF. */
export function jpeg(width: number, height: number, options: { exifBytes?: number; sof?: number } = {}): Uint8Array {
  const app0 = [0xff, 0xe0, ...u16be(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]
  const app1 = options.exifBytes === undefined ? [] : [0xff, 0xe1, ...u16be(options.exifBytes + 2), ...new Array<number>(options.exifBytes).fill(0)]
  const sof = [0xff, options.sof ?? 0xc0, ...u16be(11), 8, ...u16be(height), ...u16be(width), 1, 1, 0x11, 0]
  return bytes([0xff, 0xd8], app0, app1, sof, [0xff, 0xd9])
}

/** GIF: the header and the logical screen descriptor. */
export const gif = (width: number, height: number, version = '89a'): Uint8Array =>
  bytes(ascii(`GIF${version}`), u16le(width), u16le(height), [0, 0, 0])

/** BMP: the file header and a BITMAPINFOHEADER (40 bytes; a negative height is a top-down bitmap) or a BITMAPCOREHEADER (12). */
export function bmp(width: number, height: number, header: 'info' | 'core' = 'info'): Uint8Array {
  const dib = header === 'core'
    ? [...u32le(12), ...u16le(width), ...u16le(height), ...u16le(1), ...u16le(24)]
    : [...u32le(40), ...u32le(width), ...u32le(height >>> 0), ...u16le(1), ...u16le(24), ...new Array<number>(24).fill(0)]
  return bytes(ascii('BM'), u32le(14 + dib.length), u32le(0), u32le(14 + dib.length), dib)
}

const riff = (chunk: string, data: number[]): Uint8Array =>
  bytes(ascii('RIFF'), u32le(4 + 8 + data.length), ascii('WEBP'), ascii(chunk), u32le(data.length), data)

/** WebP, lossy (VP8): a key frame's tag, start code and 14-bit sizes. */
export const webpLossy = (width: number, height: number): Uint8Array =>
  riff('VP8 ', [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, ...u16le(width), ...u16le(height)])

/** WebP, lossless (VP8L): the signature byte and the packed 14-bit sizes, less one. */
export const webpLossless = (width: number, height: number): Uint8Array =>
  riff('VP8L', [0x2f, ...u32le(((width - 1) | ((height - 1) << 14)) >>> 0)])

/** WebP, extended (VP8X): flags and the 24-bit canvas size, less one. */
export const webpExtended = (width: number, height: number): Uint8Array =>
  riff('VP8X', [0, 0, 0, 0, ...u24le(width - 1), ...u24le(height - 1)])

const box = (type: string, ...content: number[][]): number[] => {
  const body = content.flat()
  return [...u32be(8 + body.length), ...ascii(type), ...body]
}

/**
 * An ISO-BMFF image (AVIF, or HEIC with other brands): ftyp with the major brand first and the compatible ones after,
 * then meta → iprp → ipco with one ispe per size given (a primary image and, say, a thumbnail).
 */
export function avif(sizes: Array<[number, number]>, brands: string[] = ['avif', 'mif1', 'miaf']): Uint8Array {
  const [major = 'avif', ...compatible] = brands
  const ispe = sizes.map(([width, height]) => box('ispe', u32be(0), u32be(width), u32be(height)))
  const meta = box('meta', u32be(0), box('hdlr', u32be(0), u32be(0), ascii('pict'), new Array<number>(13).fill(0)), box('iprp', box('ipco', ...ispe)))
  return bytes(box('ftyp', ascii(major), u32be(0), ...compatible.map(ascii)), meta)
}

/** Text as UTF-8 bytes. */
export const text = (content: string): Uint8Array => new TextEncoder().encode(content)

export const SVG_DOCUMENT = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- logo -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>\n'
