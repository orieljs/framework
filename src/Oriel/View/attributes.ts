import { e, isHtmlable } from './Html'
import { ViewRenderError } from './errors'

/** Props that are never attributes. */
const SKIPPED = new Set(['children', 'dangerouslySetInnerHTML', 'key', 'ref'])
/** React's SVG props written in camelCase whose attribute is hyphenated. Names SVG itself writes in camelCase (viewBox) aren't here. */
const HYPHENATED = [
  'accentHeight', 'alignmentBaseline', 'arabicForm', 'baselineShift', 'capHeight', 'clipPath', 'clipRule', 'colorInterpolation',
  'colorInterpolationFilters', 'colorProfile', 'colorRendering', 'dominantBaseline', 'enableBackground', 'fillOpacity', 'fillRule',
  'floodColor', 'floodOpacity', 'fontFamily', 'fontSize', 'fontSizeAdjust', 'fontStretch', 'fontStyle', 'fontVariant', 'fontWeight',
  'glyphName', 'glyphOrientationHorizontal', 'glyphOrientationVertical', 'horizAdvX', 'horizOriginX', 'imageRendering', 'letterSpacing',
  'lightingColor', 'markerEnd', 'markerMid', 'markerStart', 'overlinePosition', 'overlineThickness', 'paintOrder', 'panose1',
  'pointerEvents', 'renderingIntent', 'shapeRendering', 'stopColor', 'stopOpacity', 'strikethroughPosition', 'strikethroughThickness',
  'strokeDasharray', 'strokeDashoffset', 'strokeLinecap', 'strokeLinejoin', 'strokeMiterlimit', 'strokeOpacity', 'strokeWidth',
  'textAnchor', 'textDecoration', 'textRendering', 'transformOrigin', 'underlinePosition', 'underlineThickness', 'unicodeBidi',
  'unicodeRange', 'unitsPerEm', 'vAlphabetic', 'vHanging', 'vIdeographic', 'vMathematical', 'vectorEffect', 'vertAdvY', 'vertOriginX',
  'vertOriginY', 'wordSpacing', 'writingMode', 'xHeight',
]
/** React's namespaced SVG props. */
const NAMESPACED: Record<string, string> = {
  xlinkActuate: 'xlink:actuate', xlinkArcrole: 'xlink:arcrole', xlinkHref: 'xlink:href', xlinkRole: 'xlink:role', xlinkShow: 'xlink:show',
  xlinkTitle: 'xlink:title', xlinkType: 'xlink:type', xmlBase: 'xml:base', xmlLang: 'xml:lang', xmlSpace: 'xml:space', xmlnsXlink: 'xmlns:xlink',
}
const hyphenate = (prop: string) => prop.replace(/[A-Z]|(?<=[a-z])\d/g, (letter) => `-${letter.toLowerCase()}`)
/** React-style prop names that map to a different attribute. */
const RENAMED: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  ...Object.fromEntries(HYPHENATED.map((prop) => [prop, hyphenate(prop)])),
  ...NAMESPACED,
}
/** HTML attribute names: no whitespace, quotes, `<`, `>`, `/`, `=` or control characters (WHATWG). */
const VALID_NAME = /^[^\s"'<>/=\u0000-\u001f\u007f]+$/
/** CSS properties whose numbers get no `px` (React's list, trimmed to what HTML pages use). */
const UNITLESS = new Set([
  'animation-iteration-count', 'aspect-ratio', 'border-image-outset', 'border-image-slice', 'border-image-width',
  'column-count', 'columns', 'fill-opacity', 'flex', 'flex-grow', 'flex-shrink', 'flex-order', 'font-weight',
  'grid-area', 'grid-column', 'grid-column-end', 'grid-column-start', 'grid-row', 'grid-row-end', 'grid-row-start',
  'line-clamp', 'line-height', 'opacity', 'order', 'orphans', 'scale', 'stop-opacity', 'stroke-dashoffset',
  'stroke-opacity', 'stroke-width', 'tab-size', 'widows', 'z-index', 'zoom',
])

export type ClassValue = string | number | null | undefined | false | ClassValue[] | Record<string, unknown>
export type StyleObject = Record<string, string | number | null | undefined | false>

/** `class` accepts strings, arrays and `{ name: condition }` objects, like Blade's @class. */
export function classNames(value: ClassValue): string {
  if (value === null || value === undefined || value === false || value === '') return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim()
  if (Array.isArray(value)) return value.map(classNames).filter((name) => name !== '').join(' ')
  return Object.entries(value).filter(([, on]) => Boolean(on)).map(([name]) => name).join(' ')
}

const kebab = (property: string) =>
  property.startsWith('--') ? property : property.replace(/^ms([A-Z])/, '-ms-$1').replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** `{ marginTop: 4, '--gap': '1rem' }` → `margin-top:4px;--gap:1rem`. */
export function styleString(style: StyleObject): string {
  const parts: string[] = []
  for (const [property, value] of Object.entries(style)) {
    if (value === null || value === undefined || value === false || value === '') continue
    const name = kebab(property)
    const text = typeof value === 'number' && value !== 0 && !UNITLESS.has(name) && !name.startsWith('--') ? `${value}px` : String(value)
    parts.push(`${name}:${text}`)
  }
  return parts.join(';')
}

export function assertValidName(name: string, what: 'attribute' | 'tag'): void {
  if (!VALID_NAME.test(name)) throw new ViewRenderError(`Invalid ${what} name [${name}].`)
}

/** Serializes props to ` name="value"` pairs. Every value is escaped (HtmlString too); names are validated, never escaped. */
export function renderAttributes(props: Record<string, unknown>): string {
  let out = ''
  let classes = ''
  for (const [prop, value] of Object.entries(props)) {
    if (SKIPPED.has(prop)) continue
    if (value === undefined || value === null) continue
    if (typeof value === 'function' || typeof value === 'symbol') continue // event handlers do nothing on the server
    const name = RENAMED[prop] ?? prop
    assertValidName(name, 'attribute')
    // aria-*/data-* are string attributes: booleans are written out, like React.
    if (typeof value === 'boolean' && (name.startsWith('aria-') || name.startsWith('data-'))) {
      out += ` ${name}="${value}"`
      continue
    }
    if (value === false) continue
    if (name === 'class') {
      const joined = classNames(value as ClassValue)
      classes = classes === '' ? joined : joined === '' ? classes : `${classes} ${joined}`
      continue
    }
    // Boolean attributes (disabled, checked, …) are present or absent.
    if (value === true) {
      out += ` ${name}`
      continue
    }
    const text = name === 'style' && typeof value === 'object' ? styleString(value as StyleObject) : attributeText(value)
    out += ` ${name}="${e(text)}"`
  }
  return classes === '' ? out : ` class="${e(classes)}"${out}`
}

/** Attribute values are text: objects become JSON (x-data, data-*), Htmlable its markup; the caller escapes all of it. */
function attributeText(value: unknown): string {
  if (typeof value !== 'object' || value === null) return String(value)
  if (isHtmlable(value)) return value.toHtml()
  if (value instanceof Date) return value.toISOString()
  return JSON.stringify(value)
}
