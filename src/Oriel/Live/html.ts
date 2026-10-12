import { LiveError } from './errors'

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }

/** Laravel's e(): for attribute values (the snapshot JSON goes into an attribute). */
export function escapeAttribute(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]!)
}

/** The text of rendered HTML for assertSeeText(): every tag removed, attributes with it (PHP's strip_tags, roughly). */
export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title'])
/** A closing tag, or an opening tag with its (quoted) attributes. */
const TOKEN = /<\/([A-Za-z][\w:-]*)\s*>|<([A-Za-z][\w:-]*)(?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*(\/?)>/g

/** The name of the single root element of `html`; throws when there is none or there are several (Livewire's rule). */
export function rootTag(html: string, component: string): string {
  const fail = (): never => {
    throw new LiveError(`Live only supports one HTML element per component. Multiple root elements were detected for component [${component}].`)
  }
  const source = html.replace(/<!--[\s\S]*?-->/g, '').trim()
  let depth = 0
  let root: string | undefined
  let rootEnd = -1
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(source); match !== null; match = TOKEN.exec(source)) {
    const [token, closing, opening, selfClosing] = match
    if (root === undefined && match.index !== 0) fail()
    if (depth === 0 && root !== undefined) fail()
    if (opening !== undefined) {
      const tag = opening.toLowerCase()
      root ??= tag
      if (selfClosing === '/' || VOID.has(tag)) {
        if (depth === 0) rootEnd = match.index + token.length
        continue
      }
      if (RAW_TEXT.has(tag)) {
        // Search the original string: lowercasing it can change its length (U+0130), which would shift the index.
        const closer = new RegExp(`</${tag}`, 'gi')
        closer.lastIndex = TOKEN.lastIndex
        const end = closer.exec(source)
        if (end !== null) TOKEN.lastIndex = end.index
      }
      depth++
    } else if (closing !== undefined) {
      if (--depth < 0) fail()
      if (depth === 0) rootEnd = match.index + token.length
    }
  }
  if (root === undefined || depth !== 0 || source.slice(rootEnd).trim() !== '') fail()
  return root!
}

/** Adds ` name="value"` pairs (values escaped) right after the root tag's name. */
export function insertAttributesIntoRoot(html: string, attributes: Record<string, string>): string {
  const source = html.trim()
  const match = /^((?:<!--[\s\S]*?-->\s*)*<[A-Za-z][\w:-]*)/.exec(source)
  if (match === null) throw new LiveError('Live could not find the root element of the component.')
  const rendered = Object.entries(attributes)
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('')
  return match[1] + rendered + source.slice(match[1]!.length)
}
