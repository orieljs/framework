import { deflateSync } from 'node:zlib'
import { guessMimeType } from './Fakes/StorageFake'

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0))
const u16be = (n: number): number[] => [(n >>> 8) & 0xff, n & 0xff]
const u16le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff]
const u32le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]

function concat(...parts: ArrayLike<number>[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** Packs values least significant bit first, as GIF's LZW codes and WebP's lossless bitstream are. */
class BitWriter {
  private readonly bytes: number[] = []
  private buffer = 0
  private count = 0

  write(value: number, bits: number): void {
    this.buffer |= value << this.count
    this.count += bits
    while (this.count >= 8) {
      this.bytes.push(this.buffer & 0xff)
      this.buffer >>>= 8
      this.count -= 8
    }
  }

  finish(): Uint8Array {
    if (this.count > 0) this.bytes.push(this.buffer & 0xff)
    return Uint8Array.from(this.bytes)
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** A white RGB PNG. */
function png(width: number, height: number): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit, truecolor, deflate, no filter, no interlace
  const rows = new Uint8Array((width * 3 + 1) * height).fill(255)
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0 // filter byte per row
  return concat([137, 80, 78, 71, 13, 10, 26, 10], chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array()))
}

/** A Huffman table with a single one-bit code for symbol 0 (DHT). */
const oneCodeTable = (tableClass: number): number[] => [0xff, 0xc4, ...u16be(20), tableClass, 1, ...new Array<number>(15).fill(0), 0]

/**
 * A baseline greyscale JPEG in mid-grey: every 8×8 block is a DC difference of 0 then end-of-block, two one-bit codes,
 * so the scan is a run of zero bits (the last byte padded with ones).
 */
function jpeg(width: number, height: number): Uint8Array {
  const bits = Math.ceil(width / 8) * Math.ceil(height / 8) * 2
  const scan = new Uint8Array(Math.ceil(bits / 8))
  const padding = scan.length * 8 - bits
  if (padding > 0) scan[scan.length - 1] = (1 << padding) - 1
  return concat(
    [0xff, 0xd8], // SOI
    [0xff, 0xe0, ...u16be(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0], // APP0
    [0xff, 0xdb, ...u16be(67), 0, ...new Array<number>(64).fill(1)], // DQT: table 0, all ones
    [0xff, 0xc0, ...u16be(11), 8, ...u16be(height), ...u16be(width), 1, 1, 0x11, 0], // SOF0: one component
    oneCodeTable(0x00), // DHT: DC table 0
    oneCodeTable(0x10), // DHT: AC table 0
    [0xff, 0xda, ...u16be(8), 1, 1, 0x00, 0, 63, 0], // SOS
    scan,
    [0xff, 0xd9], // EOI
  )
}

/** GIF's LZW for `pixels` pixels of colour 0, the way common encoders write it (a clear code when the table is full). */
function lzwZeros(pixels: number, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize
  const end = clear + 1
  const out = new BitWriter()
  const table = new Map<number, number>()
  let codeSize = minCodeSize + 1
  let next = end + 1
  let current = 0
  out.write(clear, codeSize)
  for (let i = 1; i < pixels; i++) {
    const key = current << 8 // the current string plus one more pixel of colour 0
    const known = table.get(key)
    if (known !== undefined) {
      current = known
      continue
    }
    out.write(current, codeSize)
    if (next === 4096) {
      out.write(clear, codeSize)
      table.clear()
      codeSize = minCodeSize + 1
      next = end + 1
    } else {
      if (next >= 1 << codeSize) codeSize++
      table.set(key, next++)
    }
    current = 0
  }
  out.write(current, codeSize)
  out.write(end, codeSize)
  return out.finish()
}

/** A white GIF89a: a two-colour palette and every pixel colour 0. */
function gif(width: number, height: number): Uint8Array {
  const data = lzwZeros(width * height, 2)
  const blocks: number[] = []
  for (let offset = 0; offset < data.length; offset += 255) {
    const block = data.subarray(offset, offset + 255)
    blocks.push(block.length, ...block)
  }
  return concat(
    ascii('GIF89a'),
    [...u16le(width), ...u16le(height), 0x80, 0, 0], // a global palette of two colours
    [0xff, 0xff, 0xff, 0, 0, 0],
    [0x2c, 0, 0, 0, 0, ...u16le(width), ...u16le(height), 0], // the image descriptor
    [2],
    blocks,
    [0, 0x3b], // the end of the data, the trailer
  )
}

/** A white lossless WebP (VP8L): five one-symbol prefix codes, so the pixels themselves take no bits. */
function webp(width: number, height: number): Uint8Array {
  const bits = new BitWriter()
  bits.write(0x2f, 8)
  bits.write(width - 1, 14)
  bits.write(height - 1, 14)
  bits.write(0, 4) // no alpha hint, version 0
  bits.write(0, 3) // no transform, no colour cache, one prefix code group
  for (const symbol of [255, 255, 255, 255, 0]) {
    // green, red, blue, alpha, distance: a simple code with one 8-bit symbol
    bits.write(1, 1)
    bits.write(0, 1)
    bits.write(1, 1)
    bits.write(symbol, 8)
  }
  const data = bits.finish()
  const padded = data.length % 2 === 0 ? data : concat(data, [0])
  return concat(ascii('RIFF'), u32le(12 + padded.length), ascii('WEBP'), ascii('VP8L'), u32le(data.length), padded)
}

/** A white 24-bit BMP: bottom-up rows, each padded to four bytes. */
function bmp(width: number, height: number): Uint8Array {
  const row = Math.ceil((width * 3) / 4) * 4
  const out = new Uint8Array(54 + row * height)
  const view = new DataView(out.buffer)
  out.set(ascii('BM'))
  view.setUint32(2, out.length, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(34, row * height, true)
  for (let y = 0; y < height; y++) out.fill(0xff, 54 + y * row, 54 + y * row + width * 3)
  return out
}

/** image()'s formats by extension; any other extension gets a JPEG, as Laravel's fakes do. */
const IMAGE_FORMATS: Record<string, { type: string; encode: (width: number, height: number) => Uint8Array }> = {
  png: { type: 'image/png', encode: png },
  jpg: { type: 'image/jpeg', encode: jpeg },
  jpeg: { type: 'image/jpeg', encode: jpeg },
  gif: { type: 'image/gif', encode: gif },
  webp: { type: 'image/webp', encode: webp },
  bmp: { type: 'image/bmp', encode: bmp },
}

const extensionOf = (name: string): string => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

/** The types guessMimeType() doesn't name that validation reads by their bytes or as text, so create() can start like them. */
const MORE_MIME_TYPES: Record<string, string> = {
  bmp: 'image/bmp',
  avif: 'image/avif',
  xml: 'text/xml',
  htm: 'text/html',
  md: 'text/markdown',
  tsv: 'text/tab-separated-values',
  text: 'text/plain',
}

/** How create()'s files start for the types validation recognises by their bytes; the rest of the file is padding. */
const LEADING_BYTES: Record<string, { bytes: string | number[]; text?: boolean }> = {
  'image/jpeg': { bytes: [0xff, 0xd8, 0xff, 0xe0, ...u16be(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0] },
  'image/png': { bytes: [137, 80, 78, 71, 13, 10, 26, 10] },
  'image/gif': { bytes: 'GIF89a' },
  'image/webp': { bytes: 'RIFF\0\0\0\0WEBP' },
  'image/avif': { bytes: [0, 0, 0, 0x14, ...ascii('ftypavif'), 0, 0, 0, 0, ...ascii('avifmif1')] },
  'image/bmp': { bytes: [...ascii('BM'), 0, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0] },
  'application/pdf': { bytes: '%PDF-1.4\n' },
  'image/svg+xml': { bytes: '<svg xmlns="http://www.w3.org/2000/svg"/>\n', text: true },
  'text/html': { bytes: '<!doctype html>\n', text: true },
  'text/xml': { bytes: '<?xml version="1.0"?>\n', text: true },
}

/**
 * A file of `size` bytes that starts like `type`: text types are padded with spaces, everything else with zeros. It is
 * never empty (an empty file fails mimes), so a type with no leading bytes gets at least one zero byte.
 */
function contentFor(type: string, size: number): Uint8Array {
  const text = type.startsWith('text/') || type === 'application/json'
  const leading = LEADING_BYTES[type] ?? { bytes: text ? '\n' : [], text }
  const head = typeof leading.bytes === 'string' ? new TextEncoder().encode(leading.bytes) : Uint8Array.from(leading.bytes)
  const out = new Uint8Array(Math.max(size, head.length, 1)).fill(leading.text ? 0x20 : 0)
  out.set(head)
  return out
}

/** Laravel's UploadedFile::fake(): File objects to post as multipart uploads (t.post(uri, { avatar: file })). */
export const FakeFile = {
  /**
   * A file of `kilobytes` KiB typed by `mimeType` or the name's extension. Validation reads a file's bytes, so the
   * file starts like its type (a PDF's `%PDF-`, a PNG's signature, text for text types) and passes `mimes` for its
   * name, as Laravel's fakes do. It is at least its type's leading bytes and never empty, whatever the size asked for.
   * An image made this way has no readable size: use image() for `dimensions`.
   */
  create(name: string, kilobytes = 0, mimeType?: string): File {
    const type = mimeType ?? guessMimeType(name) ?? MORE_MIME_TYPES[extensionOf(name)] ?? 'application/octet-stream'
    return new File([contentFor(type, Math.round(kilobytes * 1024)) as Uint8Array<ArrayBuffer>], name, { type })
  },

  /**
   * A real white image of the given size in the format the name's extension asks for: png, jpg/jpeg, gif, webp or
   * bmp (any other name gets a JPEG, as Laravel's fakes do), so image, mimes and dimensions pass on it.
   */
  image(name: string, width = 10, height = 10): File {
    const format = IMAGE_FORMATS[extensionOf(name)] ?? IMAGE_FORMATS.jpeg!
    return new File([format.encode(width, height) as Uint8Array<ArrayBuffer>], name, { type: guessMimeType(name) ?? format.type })
  },
}
