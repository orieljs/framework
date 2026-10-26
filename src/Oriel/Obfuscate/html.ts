/** Renames the names in a class list found in `map`; unknown names and the whitespace between them stay. */
export function rewriteClassList(value: string, map: Record<string, string>): string {
  return value.replace(/\S+/g, (name) => map[name] ?? name)
}

/** The attributes whose value is a class list: `class`, and Live's `o:loading-class`, `o:offline-class` and the like. */
const CLASS_ATTRIBUTE = /^(class|o:[^\s=]*-class[^\s=]*)$/i
/** Elements whose content isn't markup. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noembed', 'noframes'])

/**
 * Renames the classes in an HTML document's class attributes (and Live's class attributes). Only those values
 * change: other attributes, text, comments, scripts and styles come back as they were.
 */
export function rewriteHtml(html: string, map: Record<string, string>): string {
  if (Object.keys(map).length === 0) return html
  return replaceHtmlClasses(html, (token) => map[decodeEntities(token)] ?? token)
}

/** Calls `replace` with each token of each class attribute's value (as written, entities and all), keeping the rest. */
export function replaceHtmlClasses(html: string, replace: (token: string) => string): string {
  let out = ''
  let last = 0
  let i = 0
  while (i < html.length) {
    const open = html.indexOf('<', i)
    if (open === -1) break
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4)
      i = close === -1 ? html.length : close + 3
      continue
    }
    const tag = /^<([a-zA-Z][^\s/>]*)/.exec(html.slice(open, open + 64))
    if (tag === null) {
      i = open + 1
      continue
    }
    let j = open + tag[0].length
    // The attributes, up to the tag's `>`.
    while (j < html.length && html[j] !== '>') {
      if (/[\s/]/.test(html[j]!)) {
        j++
        continue
      }
      const nameEnd = attributeNameEnd(html, j)
      const name = html.slice(j, nameEnd)
      j = nameEnd
      while (/\s/.test(html[j] ?? '')) j++
      if (html[j] !== '=') continue
      j++
      while (/\s/.test(html[j] ?? '')) j++
      const quote = html[j] === '"' || html[j] === "'" ? html[j]! : ''
      const valueStart = quote === '' ? j : j + 1
      const valueEnd = quote === '' ? unquotedEnd(html, valueStart) : indexOrEnd(html, quote, valueStart)
      if (CLASS_ATTRIBUTE.test(name)) {
        const value = html.slice(valueStart, valueEnd)
        const renamed = value.replace(/\S+/g, replace)
        if (renamed !== value) {
          out += html.slice(last, valueStart) + renamed
          last = valueEnd
        }
      }
      j = quote === '' ? valueEnd : valueEnd + 1
    }
    i = j + 1
    const element = tag[1]!.toLowerCase()
    if (RAW_TEXT.has(element)) {
      const close = new RegExp(`</${element}`, 'gi')
      close.lastIndex = i
      i = close.exec(html)?.index ?? html.length
    }
  }
  return out + html.slice(last)
}

function attributeNameEnd(html: string, i: number): number {
  let j = i + 1
  while (j < html.length && !/[\s/>=]/.test(html[j]!)) j++
  return j
}

function unquotedEnd(html: string, i: number): number {
  let j = i
  while (j < html.length && !/[\s>]/.test(html[j]!)) j++
  return j
}

function indexOrEnd(html: string, search: string, from: number): number {
  const index = html.indexOf(search, from)
  return index === -1 ? html.length : index
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** `&amp;` → `&`, `&#62;` → `>`. */
export function decodeEntities(value: string): string {
  if (!value.includes('&')) return value
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] === '#') return String.fromCodePoint(body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1)))
    return NAMED[body.toLowerCase()] ?? entity
  })
}
