/** Renames the names in a class list found in `map`; unknown names and the whitespace between them stay. */
export function rewriteClassList(value: string, map: Record<string, string>): string {
  return value.replace(/\S+/g, (name) => map[name] ?? name)
}

/** The attributes whose value is a class list: `class`, and Live's `o:loading-class`, `o:offline-class` and the like. */
const CLASS_ATTRIBUTE = /^(class|o:[^\s=]*-class[^\s=]*)$/i
/** Alpine's class bindings: a JavaScript expression (`:class`, `x-bind:class`) or class lists (`x-transition:enter-start`). */
const ALPINE_EXPRESSION = /^(:|x-bind:)class$/i
const ALPINE_CLASS_LIST = /^x-transition:(enter|leave)(-start|-end)?$/i
/** Elements whose content isn't markup. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noembed', 'noframes'])

/**
 * Renames the classes in an HTML document's class attributes (and Live's class attributes). Only those values
 * change: other attributes, text, comments, scripts and styles come back as they were.
 */
export function rewriteHtml(html: string, map: Record<string, string>): string {
  if (Object.keys(map).length === 0) return html
  return replaceHtmlClasses(html, (token) => map[decodeEntities(token)] ?? token, { alpine: true })
}

/**
 * Calls `replace` with each token of each class attribute's value (as written, entities and all), keeping the rest.
 * With `alpine`, also the class lists of Alpine's x-transition attributes, and the class names in its `:class`
 * expressions (rewriteClassExpression()).
 */
export function replaceHtmlClasses(html: string, replace: (token: string) => string, options: { alpine?: boolean } = {}): string {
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
      if (CLASS_ATTRIBUTE.test(name) || (options.alpine && ALPINE_CLASS_LIST.test(name))) {
        const value = html.slice(valueStart, valueEnd)
        const renamed = value.replace(/\S+/g, replace)
        if (renamed !== value) {
          out += html.slice(last, valueStart) + renamed
          last = valueEnd
        }
      } else if (options.alpine && ALPINE_EXPRESSION.test(name)) {
        // A rendered view writes quotes as entities: read the expression decoded, and write it back as it came.
        const raw = html.slice(valueStart, valueEnd)
        const decoded = decodeEntities(raw)
        const renamed = rewriteClassExpression(decoded, replace)
        if (renamed !== decoded) {
          out += html.slice(last, valueStart) + (raw === decoded ? renamed : encodeAttribute(renamed))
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

const ATTRIBUTE_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }
const encodeAttribute = (value: string): string => value.replace(/[&<>"']/g, (character) => ATTRIBUTE_ESCAPES[character]!)

/**
 * The class names in an Alpine `:class` expression, through `replace`: each name in a string literal, and each bare
 * object key (`{ hidden: !open }`). A template literal with `${…}`, a string compared with `==`/`!=` (not a class),
 * and everything else (calls, variables) are left as they are.
 */
export function rewriteClassExpression(expression: string, replace: (token: string) => string): string {
  let out = ''
  let previous = ''
  let i = 0
  while (i < expression.length) {
    const character = expression[i]!
    if (character === '`') {
      const end = templateEnd(expression, i)
      out += `\`${rewriteTemplate(expression.slice(i + 1, end), replace)}${expression[end] ?? ''}`
      previous = character
      i = end + 1
      continue
    }
    if (character === "'" || character === '"') {
      let end = i + 1
      while (end < expression.length && expression[end] !== character) end += expression[end] === '\\' ? 2 : 1
      const body = expression.slice(i + 1, end)
      const compared = /[=!]=$/.test(out.trimEnd()) || /^\s*[=!]=/.test(expression.slice(end + 1))
      const untouched = compared || body.includes('\\')
      out += character + (untouched ? body : body.replace(/\S+/g, replace)) + (expression[end] ?? '')
      previous = character
      i = end + 1
      continue
    }
    if (/[A-Za-z_$]/.test(character)) {
      let end = i + 1
      while (end < expression.length && /[\w$-]/.test(expression[end]!) && !(expression[end] === '-' && !/[\w$]/.test(expression[end + 1] ?? ''))) end++
      const word = expression.slice(i, end)
      const isKey = (previous === '{' || previous === ',') && /^\s*:/.test(expression.slice(end))
      const renamed = isKey ? replace(word) : word
      out += renamed === word || /^[A-Za-z_$][\w$]*$/.test(renamed) ? renamed : `'${renamed}'`
      previous = 'word'
      i = end
      continue
    }
    if (!/\s/.test(character)) previous = character
    out += character
    i++
  }
  return out
}

/** The index of the backtick closing the template literal opened at `start`, past its `${…}` parts. */
function templateEnd(code: string, start: number): number {
  let i = start + 1
  while (i < code.length && code[i] !== '`') {
    if (code[i] === '\\') i += 2
    else if (code.startsWith('${', i)) i = substitutionEnd(code, i + 2) + 1
    else i++
  }
  return i
}

/** The index of the `}` closing a `${…}` whose code starts at `start`, past nested braces, strings and templates. */
function substitutionEnd(code: string, start: number): number {
  let depth = 0
  let i = start
  while (i < code.length) {
    const character = code[i]!
    if (character === "'" || character === '"') {
      i++
      while (i < code.length && code[i] !== character) i += code[i] === '\\' ? 2 : 1
    } else if (character === '`') {
      i = templateEnd(code, i)
    } else if (character === '{') {
      depth++
    } else if (character === '}') {
      if (depth === 0) return i
      depth--
    }
    i++
  }
  return i
}

/**
 * A template literal's body: in its text, each whole word is renamed, but not one glued to a `${…}` (`btn-${size}`
 * builds a name the build can't know); the code in each `${…}` is read as a :class expression of its own.
 */
function rewriteTemplate(body: string, replace: (token: string) => string): string {
  if (body.includes('\\')) return body
  let out = ''
  let i = 0
  while (i < body.length) {
    const open = body.indexOf('${', i)
    const text = body.slice(i, open === -1 ? body.length : open)
    out += text.replace(/\S+/g, (word, offset: number) => {
      const gluedBefore = offset === 0 && i > 0
      const gluedAfter = offset + word.length === text.length && open !== -1
      return gluedBefore || gluedAfter ? word : replace(word)
    })
    if (open === -1) break
    const close = substitutionEnd(body, open + 2)
    out += `\${${rewriteClassExpression(body.slice(open + 2, close), replace)}}`
    i = close + 1
  }
  return out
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
