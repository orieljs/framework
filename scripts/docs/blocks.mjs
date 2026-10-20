// The code blocks of the docs' Markdown, as the site renders them and as `docs-typecheck.mjs` checks them.
//
//   ```ts title="routes/web.ts"   the code window's file name, and where the block sits in the docs app
//   ```tsx tab="React"            consecutive blocks with a tab show as one window with tabs
//   ```ts nocheck                 shown as written and never type-checked
//
// In a ts or tsx block, the lines before a `// ---cut---` line are compiled but not shown. Inside them,
// `// @filename: <path>` starts another file of the docs app, which the shown code can import.

const FENCE = /^((?:[ \t]*> ?)*)([ \t]*)(`{3,}|~{3,})(.*)$/
const ATTRIBUTE = /([a-z][a-z-]*)="([^"]*)"|(\S+)/g
const KEYS = new Set(['title', 'tab'])
const FLAGS = new Set(['nocheck'])
export const CUT = '// ---cut---'
const FILENAME = /^\/\/ @filename: (\S+)\s*$/

/** Removes a fence's prefix (its blockquote markers and up to its indentation) from one of its lines. */
function stripPrefix(line, depth, indent) {
  let rest = line
  for (let i = 0; i < depth; i++) {
    const marker = /^[ \t]*> ?/.exec(rest)
    if (!marker) break
    rest = rest.slice(marker[0].length)
  }
  let spaces = 0
  while (spaces < indent && rest[spaces] === ' ') spaces++
  return rest.slice(spaces)
}

/** The language, attributes and flags of a fence's info string; unknown words are reported. */
export function parseInfo(info) {
  const [lang = '', ...rest] = info.trim().split(/\s+(.*)/s)
  const meta = { lang, title: undefined, tab: undefined, nocheck: false, unknown: [] }
  for (const match of (rest[0] ?? '').matchAll(ATTRIBUTE)) {
    const [, key, value, flag] = match
    if (key !== undefined && KEYS.has(key)) meta[key] = value
    else if (flag !== undefined && FLAGS.has(flag)) meta[flag] = true
    else meta.unknown.push(match[0])
  }
  return meta
}

/**
 * Every fenced code block of a Markdown file, in order: its language and attributes, its lines, `line` (the 1-based
 * line of the opening fence) and `column` (the width of the prefix its lines lose). Fences inside list items and
 * blockquotes are found too.
 */
export function extractBlocks(markdown) {
  const lines = markdown.split(/\r?\n/)
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i])
    if (!open) continue
    const [, quotes, indentText, fence, info] = open
    if (fence[0] === '`' && info.includes('`')) continue
    const depth = (quotes.match(/>/g) ?? []).length
    const indent = indentText.replace(/\t/g, '    ').length
    const body = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const line = stripPrefix(lines[j], depth, indent)
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) break
      body.push(line)
    }
    blocks.push({ ...parseInfo(info), line: i + 1, column: quotes.length + indent, lines: body })
    i = j
  }
  return blocks
}

/**
 * Splits a block into what is shown and the files it compiles to. `files[0]` is the block's own file (its title, or
 * `snippet.ts`/`snippet.tsx` when it has none); each file's `lines` carry `md`, their 1-based line in the Markdown.
 */
export function splitBlock(block) {
  const problems = []
  const cuts = block.lines.flatMap((text, index) => (text.trim() === CUT ? [index] : []))
  if (cuts.length > 1) problems.push(`more than one "${CUT}" line`)
  const cut = cuts[0] ?? -1
  const first = block.line + 1
  const own = { path: block.title ?? `snippet.${block.lang === 'tsx' ? 'tsx' : 'ts'}`, lines: [] }
  const files = [own]
  let current = own
  block.lines.slice(0, cut === -1 ? 0 : cut).forEach((text, index) => {
    const name = FILENAME.exec(text.trim())
    if (name) {
      const path = name[1]
      if (files.some((file) => file.path === path)) problems.push(`the file ${path} is given twice`)
      current = { path, lines: [] }
      files.push(current)
    } else current.lines.push({ text, md: first + index })
  })
  const shown = block.lines.slice(cut + 1)
  shown.forEach((text, index) => {
    if (FILENAME.test(text.trim())) problems.push('a "// @filename:" line must come before the cut')
    own.lines.push({ text, md: first + cut + 1 + index })
  })
  return { shown: shown.join('\n'), files, problems }
}
