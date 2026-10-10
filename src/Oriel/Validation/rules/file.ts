import { FileType } from '@orieljs/support'
import { InvalidRuleParameterError } from '../errors'
import { imageDimensions, type Dimensions } from '../files/dimensions'
import type { BuiltinRule, RuleContext } from '../parse'
import { isUploadedFileLike } from '../parse'

const { BINARY_AND_MARKUP_TYPES, detectFileType, EMPTY, RASTER_IMAGES, SVG, TEXT } = FileType
type DetectedType = FileType.DetectedType

interface Upload {
  clientName: string
  arrayBuffer(): Promise<ArrayBuffer>
}

/** What an upload's bytes show: its type and, for a raster image, its pixel size. */
interface Inspection {
  type: DetectedType
  dimensions: Dimensions | undefined
}

const inspections = new WeakMap<object, Promise<Inspection>>()

/** Reads an upload's bytes once per file object, however many file rules look at it. */
function inspect(file: Upload): Promise<Inspection> {
  let inspection = inspections.get(file)
  if (!inspection) {
    inspection = file.arrayBuffer().then((buffer) => {
      const bytes = new Uint8Array(buffer)
      const type = detectFileType(bytes)
      return { type, dimensions: RASTER_IMAGES.has(type.mime) ? imageDimensions(bytes, type.mime) : undefined }
    })
    inspections.set(file, inspection)
  }
  return inspection
}

/** The extension of the file name the client sent, lower-cased ('' when it has none). */
function clientExtension(file: Upload): string {
  const name = file.clientName.slice(Math.max(file.clientName.lastIndexOf('/'), file.clientName.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).trim().toLowerCase()
}

const PHP_EXTENSIONS: ReadonlySet<string> = new Set(['php', 'php3', 'php4', 'php5', 'php7', 'php8', 'phtml', 'phar'])

/** Laravel's shouldBlockPhpUpload(): a file named like a PHP script fails the file rules unless the list names php. */
const blocksPhp = (file: Upload, allowed: readonly string[]): boolean => !allowed.includes('php') && PHP_EXTENSIONS.has(clientExtension(file))

/** Text formats whose bytes look like any plain text: the client's extension tells them apart, for text bytes only. */
const TEXT_FORMATS: ReadonlySet<string> = new Set(['txt', 'text', 'csv', 'tsv', 'json', 'md'])

/** The extensions of the formats recognised by their bytes: a file name alone never earns one. */
const RECOGNISED_EXTENSIONS: ReadonlySet<string> = new Set(BINARY_AND_MARKUP_TYPES.flatMap(({ extensions }) => extensions))

const lower = (values: readonly string[]): string[] => values.map((value) => value.trim().toLowerCase())

/**
 * mimes: the detected type must be one the list names (jpg and jpeg are one, as in Laravel).
 * - A format recognised by its bytes (images, SVG, PDF, HTML, XML) passes only by its own extensions.
 * - Plain text passes `txt`, or the client's extension when that names no recognised format (`csv`, `json`, `yaml`, …).
 * - Bytes no format matches (docx, zip, mp4, …) pass by the client's extension, unless that extension names a
 *   recognised format or a text format, which the bytes would have shown.
 * - An empty file fails.
 */
function meetsMimes(type: DetectedType, extension: string, allowed: ReadonlySet<string>): boolean {
  if (type === EMPTY) return false
  if (type === TEXT && allowed.has('txt')) return true
  if (type !== TEXT && type.extensions.length > 0) return type.extensions.some((name) => allowed.has(name))
  if (!allowed.has(extension) || RECOGNISED_EXTENSIONS.has(extension)) return false
  return type === TEXT || !TEXT_FORMATS.has(extension)
}

function allowedExtensions(ctx: RuleContext): Set<string> {
  const allowed = new Set(lower(ctx.parameters))
  if (allowed.has('jpg') || allowed.has('jpeg')) allowed.add('jpg').add('jpeg')
  return allowed
}

const listed = (ctx: RuleContext): Record<string, string> => ({ values: ctx.parameters.join(', ') })

const DIMENSION_KEYS = ['width', 'height', 'min_width', 'min_height', 'max_width', 'max_height', 'ratio'] as const
type DimensionKey = (typeof DIMENSION_KEYS)[number]
type DimensionConstraints = Partial<Record<DimensionKey, number>>

/** 'min_width=800' → ['min_width', '800']. */
function namedParameter(parameter: string): [string, string] {
  const at = parameter.indexOf('=')
  return at === -1 ? [parameter, ''] : [parameter.slice(0, at), parameter.slice(at + 1)]
}

/** '3/2' or '1.5' (Laravel reads a ratio as a number, optionally over a whole number). */
function parseRatio(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+))?$/.exec(value.trim())
  if (!match) return undefined
  const ratio = Number(match[1]) / Number(match[2] ?? 1)
  return Number.isFinite(ratio) && ratio > 0 ? ratio : undefined
}

/** dimensions' parameters as numbers. A name Oriel doesn't know or a value it can't read is a developer error. */
function dimensionConstraints(parameters: readonly string[]): DimensionConstraints {
  if (parameters.length === 0) throw new InvalidRuleParameterError('dimensions', '', `expected one or more of ${DIMENSION_KEYS.join(', ')}`)
  const constraints: DimensionConstraints = {}
  for (const parameter of parameters) {
    const [key, value] = namedParameter(parameter)
    if (!(DIMENSION_KEYS as readonly string[]).includes(key)) {
      throw new InvalidRuleParameterError('dimensions', parameter, `expected one of ${DIMENSION_KEYS.join(', ')}`)
    }
    const number = key === 'ratio' ? parseRatio(value) : /^\d+$/.test(value) ? Number(value) : undefined
    if (number === undefined) {
      throw new InvalidRuleParameterError('dimensions', parameter, key === 'ratio' ? 'expected a ratio such as 3/2 or 1.5' : 'expected a whole number of pixels')
    }
    constraints[key as DimensionKey] = number
  }
  return constraints
}

/** Laravel's failsBasicDimensionChecks() and failsRatioCheck(), inverted. */
function meetsDimensions(constraints: DimensionConstraints, { width, height }: Dimensions): boolean {
  const { width: exactWidth, height: exactHeight, min_width, max_width, min_height, max_height, ratio } = constraints
  if (exactWidth !== undefined && width !== exactWidth) return false
  if (exactHeight !== undefined && height !== exactHeight) return false
  if (min_width !== undefined && width < min_width) return false
  if (max_width !== undefined && width > max_width) return false
  if (min_height !== undefined && height < min_height) return false
  if (max_height !== undefined && height > max_height) return false
  // The tolerance is Laravel's: about one pixel at the image's size.
  return ratio === undefined || Math.abs(ratio - width / height) <= 1 / (Math.max((width + height) / 2, height) + 1)
}

export const fileRules: Record<string, BuiltinRule> = {
  file: { validate: (ctx) => isUploadedFileLike(ctx.value), messageKey: () => 'file' },

  /** A JPEG, PNG, GIF, WebP, AVIF or BMP by its bytes; SVG only as `image:allow_svg` (Laravel 12). */
  image: {
    validate: async (ctx) => {
      if (!isUploadedFileLike(ctx.value) || blocksPhp(ctx.value, [])) return false
      const { type } = await inspect(ctx.value)
      return RASTER_IMAGES.has(type.mime) || (type === SVG && ctx.parameters.includes('allow_svg'))
    },
    messageKey: () => 'image',
  },

  mimes: {
    validate: async (ctx) => {
      if (!isUploadedFileLike(ctx.value)) return false
      const allowed = allowedExtensions(ctx)
      if (blocksPhp(ctx.value, [...allowed])) return false
      return meetsMimes((await inspect(ctx.value)).type, clientExtension(ctx.value), allowed)
    },
    messageKey: () => 'mimes',
    replacements: listed,
  },

  /**
   * The detected MIME type is listed, or its `type/*` wildcard is. `image/*` includes SVG (`image/svg+xml`), as in
   * Laravel: the rule for photos is `image`.
   */
  mimetypes: {
    validate: async (ctx) => {
      if (!isUploadedFileLike(ctx.value)) return false
      const allowed = lower(ctx.parameters)
      if (blocksPhp(ctx.value, allowed)) return false
      const { mime } = (await inspect(ctx.value)).type
      return allowed.includes(mime) || allowed.includes(`${mime.split('/')[0]}/*`)
    },
    messageKey: () => 'mimetypes',
    replacements: listed,
  },

  /**
   * The pixel size read from the image's header meets every constraint: width, height, min_width, max_width,
   * min_height, max_height, ratio. SVG and images whose header can't be read fail.
   */
  dimensions: {
    validate: async (ctx) => {
      const constraints = dimensionConstraints(ctx.parameters)
      if (!isUploadedFileLike(ctx.value)) return false
      const { dimensions } = await inspect(ctx.value)
      return dimensions !== undefined && meetsDimensions(constraints, dimensions)
    },
    messageKey: () => 'dimensions',
    replacements: (ctx) => Object.fromEntries(ctx.parameters.map(namedParameter)),
  },

  /** The client file name's extension is listed (Laravel 11). It checks the name only: pair it with mimes or image. */
  extensions: {
    validate: (ctx) => {
      if (!isUploadedFileLike(ctx.value)) return false
      const allowed = lower(ctx.parameters)
      return !blocksPhp(ctx.value, allowed) && allowed.includes(clientExtension(ctx.value))
    },
    messageKey: () => 'extensions',
    replacements: listed,
  },
}
