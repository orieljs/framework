import { describe, expect, test } from 'vitest'
import { imageDimensions } from '../../src/Oriel/Validation/files/dimensions'
import { avif, bmp, gif, jpeg, png, text, webpExtended, webpLossless, webpLossy } from './support/headers'

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** The fixture's JPEG (SOI, an 18-byte APP0, then the SOF) with `inserted` placed between the APP0 and the SOF. */
const jpegWith = (inserted: Uint8Array): Uint8Array => {
  const file = jpeg(1200, 800)
  return concat(file.subarray(0, 20), inserted, file.subarray(20))
}

/** A full-size APP2 segment (an ICC profile chunk, say): the marker, a length of 0xffff, and 65533 bytes. */
const app2 = (): Uint8Array => concat(new Uint8Array([0xff, 0xe2, 0xff, 0xff]), new Uint8Array(0xffff - 2))

/** The fixture's AVIF with `count` empty 8-byte `free` boxes between its ftyp and its meta. */
const avifWithFreeBoxes = (count: number): Uint8Array => {
  const file = avif([[1600, 900]])
  const ftypEnd = new DataView(file.buffer, file.byteOffset).getUint32(0)
  const free = new Uint8Array(count * 8)
  for (let offset = 0; offset < free.length; offset += 8) free.set([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65], offset)
  return concat(file.subarray(0, ftypEnd), free, file.subarray(ftypEnd))
}

describe('imageDimensions() reads the pixel size from the header', () => {
  test('PNG (IHDR), GIF (logical screen), BMP (info and core headers, top-down too)', () => {
    expect(imageDimensions(png(800, 400), 'image/png')).toEqual({ width: 800, height: 400 })
    expect(imageDimensions(png(70000, 3), 'image/png')).toEqual({ width: 70000, height: 3 })
    expect(imageDimensions(gif(320, 200), 'image/gif')).toEqual({ width: 320, height: 200 })
    expect(imageDimensions(bmp(640, 480), 'image/bmp')).toEqual({ width: 640, height: 480 })
    expect(imageDimensions(bmp(640, -480), 'image/bmp')).toEqual({ width: 640, height: 480 })
    expect(imageDimensions(bmp(64, 48, 'core'), 'image/bmp')).toEqual({ width: 64, height: 48 })
  })

  test('JPEG: the first frame header, past any EXIF segment, baseline or progressive', () => {
    expect(imageDimensions(jpeg(1920, 1080), 'image/jpeg')).toEqual({ width: 1920, height: 1080 })
    expect(imageDimensions(jpeg(1200, 800, { exifBytes: 30_000 }), 'image/jpeg')).toEqual({ width: 1200, height: 800 })
    expect(imageDimensions(jpeg(1200, 800, { sof: 0xc2 }), 'image/jpeg')).toEqual({ width: 1200, height: 800 })
  })

  test('WebP: lossy (VP8), lossless (VP8L) and extended (VP8X)', () => {
    expect(imageDimensions(webpLossy(1024, 768), 'image/webp')).toEqual({ width: 1024, height: 768 })
    expect(imageDimensions(webpLossless(16383, 1), 'image/webp')).toEqual({ width: 16383, height: 1 })
    expect(imageDimensions(webpExtended(4000, 3000), 'image/webp')).toEqual({ width: 4000, height: 3000 })
  })

  test('AVIF: the largest ispe property (the primary image, not its thumbnail)', () => {
    expect(imageDimensions(avif([[1600, 900]]), 'image/avif')).toEqual({ width: 1600, height: 900 })
    expect(imageDimensions(avif([[160, 90], [1600, 900]]), 'image/avif')).toEqual({ width: 1600, height: 900 })
  })

  test('a truncated or damaged header, a zero size, or another type has no dimensions', () => {
    expect(imageDimensions(png(800, 400).subarray(0, 20), 'image/png')).toBeUndefined()
    expect(imageDimensions(jpeg(800, 400).subarray(0, 26), 'image/jpeg')).toBeUndefined()
    expect(imageDimensions(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg')).toBeUndefined()
    expect(imageDimensions(webpLossy(10, 10).subarray(0, 24), 'image/webp')).toBeUndefined()
    expect(imageDimensions(avif([]), 'image/avif')).toBeUndefined()
    expect(imageDimensions(png(0, 400), 'image/png')).toBeUndefined()
    expect(imageDimensions(text('<svg width="10" height="10"/>'), 'image/svg+xml')).toBeUndefined()
  })

  test('a JPEG gets 1024 marker steps (fill bytes, markers, segments) to reach its frame header', () => {
    // APP0, the fill bytes and the SOF are a step each: 1022 fill bytes put the SOF on the 1024th step.
    expect(imageDimensions(jpegWith(new Uint8Array(1022).fill(0xff)), 'image/jpeg')).toEqual({ width: 1200, height: 800 })
    expect(imageDimensions(jpegWith(new Uint8Array(1023).fill(0xff)), 'image/jpeg')).toBeUndefined()
    expect(imageDimensions(jpegWith(new Uint8Array(1025).fill(0xff)), 'image/jpeg')).toBeUndefined()
  })

  test('a JPEG with 300 full-size APP2 segments (about 19 MiB) before its frame header still has its size', () => {
    const segments = concat(...Array.from({ length: 300 }, app2))
    expect(imageDimensions(jpegWith(segments), 'image/jpeg')).toEqual({ width: 1200, height: 800 })
  })

  test('an ISO-BMFF walk reads 1024 boxes: a meta box after more is not found', () => {
    // ftyp and the free boxes come first: 1022 of them make meta the 1024th top-level box.
    expect(imageDimensions(avifWithFreeBoxes(1022), 'image/avif')).toEqual({ width: 1600, height: 900 })
    expect(imageDimensions(avifWithFreeBoxes(1023), 'image/avif')).toBeUndefined()
    expect(imageDimensions(avifWithFreeBoxes(1100), 'image/avif')).toBeUndefined()
  })
})
