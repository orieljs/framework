/** A class selector found in CSS: where its name starts and ends (after the dot), and the name unescaped. */
interface ClassToken {
  start: number
  end: number
  name: string
}

/** The class names a style sheet's selectors use, unescaped, each once, sorted. */
export function classNamesInCss(css: string): string[] {
  return [...new Set(classTokens(css).map((token) => token.name))].sort()
}

/** Renames the class selectors found in `map`; everything else (declarations, at-rules, ids, comments) stays as it is. */
export function rewriteCss(css: string, map: Record<string, string>): string {
  return replaceCssClasses(css, (raw, name) => map[name] ?? raw)
}

/** Calls `replace` with each class selector's name, as written (`md\:flex`) and unescaped (`md:flex`), keeping the rest. */
export function replaceCssClasses(css: string, replace: (raw: string, name: string) => string): string {
  let out = ''
  let last = 0
  for (const token of classTokens(css)) {
    out += css.slice(last, token.start) + replace(css.slice(token.start, token.end), token.name)
    last = token.end
  }
  return out + css.slice(last)
}

/**
 * Calls `replace` with each class selector's name in a selector list, as written (escapes and all), keeping the
 * rest: the selectors scripts pass to `querySelector()` and `closest()`.
 */
export function replaceSelectorClasses(selector: string, replace: (name: string) => string): string {
  let out = ''
  let last = 0
  for (const token of selectorClasses(selector, 0, selector.length)) {
    out += selector.slice(last, token.start) + replace(selector.slice(token.start, token.end))
    last = token.end
  }
  return out + selector.slice(last)
}

/**
 * Every class selector in a style sheet. The sheet is cut into segments ending at `{`, `;` or `}` (outside strings,
 * comments and brackets); a segment ending at `{` is a rule's prelude, and only the preludes that aren't at-rules are
 * selectors. Declarations are never read, so `.5rem` and `url(./a.png)` aren't mistaken for classes.
 */
function classTokens(css: string): ClassToken[] {
  const tokens: ClassToken[] = []
  let start = 0
  let depth = 0
  let i = 0
  while (i < css.length) {
    const char = css[i]!
    if (char === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2)
      i = close === -1 ? css.length : close + 2
      continue
    }
    if (char === '"' || char === "'") {
      i = skipString(css, i)
      continue
    }
    if (char === '\\') {
      i += 2
      continue
    }
    if (char === '(' || char === '[') depth++
    else if ((char === ')' || char === ']') && depth > 0) depth--
    else if (depth === 0 && (char === '{' || char === ';' || char === '}')) {
      if (char === '{' && !isAtRule(css, start, i)) tokens.push(...selectorClasses(css, start, i))
      start = i + 1
    }
    i++
  }
  return tokens
}

function isAtRule(css: string, start: number, end: number): boolean {
  return /^(\s|\/\*[\s\S]*?\*\/)*@/.test(css.slice(start, end))
}

/** The class selectors in a selector list, skipping strings (attribute values) and comments. */
function selectorClasses(css: string, start: number, end: number): ClassToken[] {
  const tokens: ClassToken[] = []
  let i = start
  while (i < end) {
    const char = css[i]!
    if (char === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2)
      i = close === -1 ? end : close + 2
    } else if (char === '"' || char === "'") {
      i = skipString(css, i)
    } else if (char === '\\') {
      i += 2
    } else if (char === '.' && startsIdentifier(css, i + 1)) {
      const nameEnd = identifierEnd(css, i + 1, end)
      tokens.push({ start: i + 1, end: nameEnd, name: unescapeCssName(css.slice(i + 1, nameEnd)) })
      i = nameEnd
    } else {
      i++
    }
  }
  return tokens
}

function skipString(css: string, open: number): number {
  const quote = css[open]
  let i = open + 1
  while (i < css.length && css[i] !== quote && css[i] !== '\n') i += css[i] === '\\' ? 2 : 1
  return i + 1
}

const isNameChar = (char: string | undefined) => char !== undefined && (/[\w-]/.test(char) || char.charCodeAt(0) >= 0x80)
const isNameStart = (char: string | undefined) => char !== undefined && (/[a-zA-Z_]/.test(char) || char.charCodeAt(0) >= 0x80)

/** Whether an identifier starts here: a letter, `_`, an escape or a non-ASCII character, or `-` before one of those. */
function startsIdentifier(css: string, i: number): boolean {
  const char = css[i]
  if (char === '\\') return css[i + 1] !== undefined && css[i + 1] !== '\n'
  if (char === '-') return isNameStart(css[i + 1]) || css[i + 1] === '-' || css[i + 1] === '\\'
  return isNameStart(char)
}

function identifierEnd(css: string, i: number, end: number): number {
  while (i < end) {
    if (css[i] === '\\') {
      const hex = /^[0-9a-fA-F]{1,6}[ \t\n]?/.exec(css.slice(i + 1, i + 8))
      i += hex === null ? 2 : 1 + hex[0].length
    } else if (isNameChar(css[i])) {
      i++
    } else {
      break
    }
  }
  return i
}

/** `md\:flex` → `md:flex`, `\32 xl` → `2xl`. */
export function unescapeCssName(name: string): string {
  return name.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\([\s\S])/g, (_, hex: string | undefined, char: string | undefined) =>
    hex === undefined ? char! : String.fromCodePoint(Number.parseInt(hex, 16)),
  )
}
