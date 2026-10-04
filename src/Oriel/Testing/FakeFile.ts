import { deflateSync } from 'node:zlib'
import { guessMimeType } from './Fakes/StorageFake'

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

/** A valid white RGB PNG of the given size. */
function png(width: number, height: number): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit, truecolor, deflate, no filter, no interlace
  const rows = new Uint8Array((width * 3 + 1) * height).fill(255)
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0 // filter byte per row
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** Laravel's UploadedFile::fake(): File objects to post as multipart uploads (t.post(uri, { avatar: file })). */
export const FakeFile = {
  /** A file of `kilobytes` KiB (zero bytes), typed by `mimeType` or the extension. */
  create(name: string, kilobytes = 0, mimeType?: string): File {
    return new File([new Uint8Array(Math.round(kilobytes * 1024))], name, { type: mimeType ?? guessMimeType(name) ?? 'application/octet-stream' })
  },

  /** A real PNG image of the given size (typed by the name's extension, like Laravel's image()). */
  image(name: string, width = 10, height = 10): File {
    return new File([png(width, height) as Uint8Array<ArrayBuffer>], name, { type: guessMimeType(name) ?? 'image/png' })
  },
}
