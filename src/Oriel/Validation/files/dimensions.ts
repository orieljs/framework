/** An image's size in pixels, as its header declares it (what PHP's getimagesize() reports for Laravel). */
export interface Dimensions {
  readonly width: number
  readonly height: number
}

type Reader = (view: DataView) => Dimensions | undefined

/** JPEG frame headers (SOF0–SOF15, without DHT, JPG and DAC), baseline, progressive or lossless. */
const FRAME_MARKERS: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

/** The steps (a fill byte, a marker or a segment each) a JPEG gets to reach its frame header; real ones need a few dozen. */
const MAX_JPEG_STEPS = 1024

/** The boxes one ISO-BMFF walk reads; real images have a handful at each level. */
const MAX_BOXES = 1024

const fourcc = (view: DataView, offset: number): string =>
  String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3))

const u24le = (view: DataView, offset: number): number =>
  view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16)

const READERS: Record<string, Reader> = {
  'image/png': (view) => (fourcc(view, 12) === 'IHDR' ? { width: view.getUint32(16), height: view.getUint32(20) } : undefined),
  'image/gif': (view) => ({ width: view.getUint16(6, true), height: view.getUint16(8, true) }),
  'image/bmp': (view) =>
    view.getUint32(14, true) === 12
      ? { width: view.getUint16(18, true), height: view.getUint16(20, true) }
      : { width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) },
  'image/jpeg': jpeg,
  'image/webp': webp,
  'image/avif': avif,
}

/** The size declared in the header of an image of the given detected type, or undefined when it can't be read. */
export function imageDimensions(bytes: Uint8Array, mime: string): Dimensions | undefined {
  const reader = READERS[mime]
  if (!reader) return undefined
  try {
    const size = reader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    return size && size.width > 0 && size.height > 0 ? size : undefined
  } catch (error) {
    // A header cut short reads past the end of the bytes: the image has no readable size.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

/** Walks the marker segments to the first frame header. */
function jpeg(view: DataView): Dimensions | undefined {
  let offset = 2
  for (let step = 0; step < MAX_JPEG_STEPS && offset + 4 <= view.byteLength; step++) {
    if (view.getUint8(offset) !== 0xff) return undefined
    const marker = view.getUint8(offset + 1)
    if (marker === 0xff) offset += 1 // a fill byte
    else if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) offset += 2 // no length
    else if (marker === 0xd9 || marker === 0xda) return undefined // the image ends, or its data starts, before any frame header
    else if (FRAME_MARKERS.has(marker)) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) }
    else offset += 2 + view.getUint16(offset + 2)
  }
  return undefined
}

/** VP8 (lossy), VP8L (lossless) or VP8X (extended) chunks. */
function webp(view: DataView): Dimensions | undefined {
  const chunk = fourcc(view, 12)
  if (chunk === 'VP8 ') {
    if (view.getUint8(23) !== 0x9d || view.getUint8(24) !== 0x01 || view.getUint8(25) !== 0x2a) return undefined
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    if (view.getUint8(20) !== 0x2f) return undefined
    const bits = view.getUint32(21, true)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') return { width: u24le(view, 24) + 1, height: u24le(view, 27) + 1 }
  return undefined
}

interface Box {
  type: string
  /** Where the box's content starts. */
  start: number
  end: number
}

/** The ISO-BMFF boxes between start and end. */
function* boxes(view: DataView, start: number, end: number): Generator<Box> {
  let offset = start
  for (let count = 0; count < MAX_BOXES && offset + 8 <= end; count++) {
    let size = view.getUint32(offset)
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(offset + 8))
      header = 16
    } else if (size === 0) {
      size = end - offset
    }
    if (size < header || offset + size > end) return
    yield { type: fourcc(view, offset + 4), start: offset + header, end: offset + size }
    offset += size
  }
}

const findBox = (view: DataView, start: number, end: number, type: string): Box | undefined => {
  for (const box of boxes(view, start, end)) if (box.type === type) return box
  return undefined
}

/** The largest ispe (image spatial extents) property in meta → iprp → ipco: the primary image, not a thumbnail. */
function avif(view: DataView): Dimensions | undefined {
  const meta = findBox(view, 0, view.byteLength, 'meta')
  // meta is a full box: its version and flags come before its children.
  const iprp = meta && findBox(view, meta.start + 4, meta.end, 'iprp')
  const ipco = iprp && findBox(view, iprp.start, iprp.end, 'ipco')
  if (!ipco) return undefined
  let largest: Dimensions | undefined
  for (const box of boxes(view, ipco.start, ipco.end)) {
    if (box.type !== 'ispe') continue
    const size = { width: view.getUint32(box.start + 4), height: view.getUint32(box.start + 8) }
    if (!largest || size.width * size.height > largest.width * largest.height) largest = size
  }
  return largest
}
