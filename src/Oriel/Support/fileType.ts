/**
 * What a file's bytes show it to be, read from its leading bytes the way PHP's finfo reads them for Laravel (the file
 * validation rules, and the extension a stored upload gets). The client's file name and MIME type are never consulted.
 */
export interface DetectedType {
  /** 'image/png', 'text/plain', …; 'application/octet-stream' when no format matches, 'application/x-empty' for no bytes. */
  readonly mime: string
  /** The extensions that name the type, the usual one first. Empty when the bytes match no format. */
  readonly extensions: readonly string[]
}

/** Frozen, extensions too: the types are shared constants, compared by identity. */
const type = (mime: string, ...extensions: string[]): DetectedType =>
  Object.freeze({ mime, extensions: Object.freeze(extensions) })

export const JPEG = type('image/jpeg', 'jpg', 'jpeg')
export const PNG = type('image/png', 'png')
export const GIF = type('image/gif', 'gif')
export const WEBP = type('image/webp', 'webp')
export const AVIF = type('image/avif', 'avif')
export const BMP = type('image/bmp', 'bmp')
export const SVG = type('image/svg+xml', 'svg')
export const PDF = type('application/pdf', 'pdf')
export const HTML = type('text/html', 'html', 'htm')
export const XML = type('text/xml', 'xml')
export const TEXT = type('text/plain', 'txt')
export const UNKNOWN = type('application/octet-stream')
export const EMPTY = type('application/x-empty')

/** The raster formats the image rule accepts: Laravel 12's jpg, jpeg, png, gif, bmp and webp, plus AVIF. */
export const RASTER_IMAGES: ReadonlySet<string> = new Set([JPEG, PNG, GIF, WEBP, AVIF, BMP].map(({ mime }) => mime))

/** Every format recognised by its bytes other than plain text. */
export const BINARY_AND_MARKUP_TYPES: readonly DetectedType[] = [JPEG, PNG, GIF, WEBP, AVIF, BMP, SVG, PDF, HTML, XML]

/**
 * How much of a file is read to tell its type: the window checked for binary bytes (libmagic reads its first megabyte
 * too). Uploads read this much to be named, so naming and validation see the same bytes.
 */
export const SNIFF_BYTES = 1024 * 1024
/** How much is decoded to find the root element of markup. */
const MARKUP_SNIFF_BYTES = 64 * 1024
/** How many prolog items (declarations, comments, doctypes) are walked to find the root element (real files: a few). */
const MAX_PROLOG_ITEMS = 64
/**
 * 1 for each byte text never contains: every control byte but BEL, BS, TAB, LF, VT, FF, CR and ESC (libmagic's text
 * characters), and DEL.
 */
const BINARY_BYTES = new Uint8Array(256).fill(1, 0, 0x20)
for (const byte of [0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b]) BINARY_BYTES[byte] = 0
BINARY_BYTES[0x7f] = 1
/** How much of an ftyp box is searched for its brands, whatever size it claims (real ones name a handful). */
const FTYP_SCAN_BYTES = 1024
/** The sizes of the BMP info headers (core, info, v2 to v5). */
const BMP_HEADER_SIZES: ReadonlySet<number> = new Set([12, 40, 52, 56, 64, 108, 124])

const ascii = (bytes: Uint8Array, offset: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(offset, offset + length))

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  bytes.length >= signature.length && signature.every((byte, i) => bytes[i] === byte)

const u32be = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0

const u32le = (bytes: Uint8Array, offset: number): number =>
  (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0

/** The type the bytes show. */
export function detectFileType(bytes: Uint8Array): DetectedType {
  if (bytes.length === 0) return EMPTY
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return JPEG
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return PNG
  const head = ascii(bytes, 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') return GIF
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return WEBP
  if (isAvif(bytes)) return AVIF
  if (ascii(bytes, 0, 2) === 'BM' && bytes.length >= 18 && BMP_HEADER_SIZES.has(u32le(bytes, 14))) return BMP
  if (ascii(bytes, 0, 5) === '%PDF-') return PDF
  return detectText(bytes)
}

/** An ISO-BMFF file whose ftyp box names the avif (still) or avis (sequence) brand, as its major or a compatible brand. */
function isAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || ascii(bytes, 4, 4) !== 'ftyp') return false
  const isAvifBrand = (offset: number): boolean => {
    const brand = ascii(bytes, offset, 4)
    return brand === 'avif' || brand === 'avis'
  }
  if (isAvifBrand(8)) return true
  const end = Math.min(u32be(bytes, 0), bytes.length, FTYP_SCAN_BYTES)
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (isAvifBrand(offset)) return true
  }
  return false
}

/** Text has no binary control bytes; markup is told apart by its root element. */
function detectText(bytes: Uint8Array): DetectedType {
  const end = Math.min(bytes.length, SNIFF_BYTES)
  for (let i = 0; i < end; i++) {
    if (BINARY_BYTES[bytes[i]!] === 1) return UNKNOWN
  }
  const content = new TextDecoder().decode(bytes.subarray(0, MARKUP_SNIFF_BYTES)).trimStart()
  if (!content.startsWith('<')) return TEXT
  const root = rootElement(content)
  if (root === 'svg' || root?.endsWith(':svg')) return SVG
  if (root === 'html') return HTML
  return content.startsWith('<?xml') ? XML : HTML
}

/**
 * The name of the first element (lower-cased), after the XML declaration, processing instructions, comments and
 * doctype. None when the prolog doesn't end or has more than MAX_PROLOG_ITEMS items, so such markup is never read as
 * SVG.
 */
function rootElement(markup: string): string | undefined {
  let rest = markup
  for (let items = 0; ; items++) {
    const skip = prologItemLength(rest)
    if (skip === 0) return /^<([A-Za-z_][\w.:-]*)/.exec(rest)?.[1]?.toLowerCase()
    if (skip === -1 || items === MAX_PROLOG_ITEMS) return undefined
    rest = rest.slice(skip).trimStart()
  }
}

/** How many characters the prolog item at the start takes: 0 when it starts an element (or isn't markup), -1 when it never ends. */
function prologItemLength(rest: string): number {
  const through = (index: number, length: number) => (index === -1 ? -1 : index + length)
  if (rest.startsWith('<?')) return through(rest.indexOf('?>'), 2)
  if (rest.startsWith('<!--')) return through(rest.indexOf('-->'), 3)
  if (/^<!doctype/i.test(rest)) {
    // An internal subset ([ … ]) opens before the doctype's first '>', and may itself contain '>'.
    const close = rest.indexOf('>')
    if (close === -1) return -1
    const subset = rest.slice(0, close).indexOf('[')
    if (subset === -1) return close + 1
    const subsetEnd = rest.indexOf(']', subset)
    return subsetEnd === -1 ? -1 : through(rest.indexOf('>', subsetEnd), 1)
  }
  return 0
}
