import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/** A class name the CSS renames, written where the build can't rename it. */
export interface UnseenClass {
  name: string
  file: string
  line: number
  /** Set for a piece of a class an Alpine binding builds around `${…}`, which can't be renamed: `items-` in
   * `items-${…}` is a prefix, `-dark` in `${…}-dark` a suffix. */
  piece?: 'prefix' | 'suffix'
}

/** A quoted string on one line: '…', "…" or `…` (a template with ${…} is skipped where it's read). */
const STRING = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g
/** Where a single word is a class: after a class or className key, or as classList's argument. */
const CLASS_CONTEXT = /(?:class(?:Name)?|Class)\s*[:=]\s*$|classList\.\w+\(\s*(?:[^)]*,\s*)?$/
/** A module specifier, which is never a class. */
const SPECIFIER = /(?:\bfrom|\bimport\s*\(|\brequire\s*\()\s*$/

/**
 * The renamed class names written where the build doesn't rename them, which would lose their styles in production:
 * strings in the server's own code (app/ and routes/, the .ts files: what a controller sends as Inertia props), and in
 * the inline scripts of views. A view's markup and a Live component's are left out, since Oriel renames the HTML the
 * server sends. A string counts when each of its words is a renamed class; a single word only when it reads like a
 * utility class (a `-`, `:` or `/` in it) or stands where a class goes (a class key, classList).
 */
export function findUnseenClasses(root: string, map: Readonly<Record<string, string>>): UnseenClass[] {
  if (Object.keys(map).length === 0) return []
  const found: UnseenClass[] = []
  const seen = new Set<string>()
  const add = (name: string, file: string, line: number) => {
    const key = `${file}\0${name}`
    if (seen.has(key)) return
    seen.add(key)
    found.push({ name, file, line })
  }
  const addPiece = (piece: string, side: 'prefix' | 'suffix', file: string, line: number) => {
    const key = `${file}\0${piece}\0${side}`
    if (seen.has(key)) return
    seen.add(key)
    found.push({ name: piece, file, line, piece: side })
  }
  for (const folder of ['app', 'routes']) {
    for (const file of sourceFiles(join(root, folder), (name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))) {
      scan(readFileSync(file, 'utf8'), 0, map, (name, line) => add(name, relative(root, file), line))
    }
  }
  // Alpine bindings in what the server renders: a class built around ${…} can't be renamed in the HTML.
  for (const folder of ['resources/views', 'app']) {
    for (const file of sourceFiles(join(root, folder), (name) => /\.(tsx|jsx)$/.test(name))) {
      const code = readFileSync(file, 'utf8')
      for (const binding of code.matchAll(/(?:x-bind:class|\s:class)=(["'])([\s\S]*?)\1/g)) {
        for (const { text, side } of gluedPieces(binding[2]!)) {
          const known = Object.keys(map).some((name) => (side === 'prefix' ? name.startsWith(text) : name.endsWith(text)))
          if (known) addPiece(text, side, relative(root, file), lineOf(code, binding.index))
        }
      }
    }
  }
  for (const file of sourceFiles(join(root, 'resources/views'), (name) => /\.(tsx|ts|jsx|js)$/.test(name))) {
    const code = readFileSync(file, 'utf8')
    for (const script of code.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
      const start = script.index + script[0].indexOf('>') + 1
      scan(script[1]!, lineOf(code, start) - 1, map, (name, line) => add(name, relative(root, file), line), code.slice(0, start))
    }
  }
  return found
}

/** Reports the renamed classes in `code`'s strings; `lineOffset` and `before` place a script inside its file. */
function scan(code: string, lineOffset: number, map: Readonly<Record<string, string>>, report: (name: string, line: number) => void, before = ''): void {
  for (const match of code.matchAll(STRING)) {
    const [, quote, body] = match
    if (quote === '`' && body!.includes('${')) continue
    if (/[<>={}$]/.test(body!)) continue
    const words = body!.trim().split(/\s+/)
    if (words[0] === '' || !words.every((word) => map[word] !== undefined)) continue
    const preceding = (before + code.slice(0, match.index)).slice(-80)
    if (SPECIFIER.test(preceding)) continue
    if (words.length === 1 && !/[-:/]/.test(words[0]!) && !CLASS_CONTEXT.test(preceding)) continue
    const line = lineOffset + lineOf(code, match.index)
    for (const word of words) report(word, line)
  }
}

const lineOf = (code: string, index: number): number => code.slice(0, index).split('\n').length

/**
 * The pieces of class names glued to a `${…}` in a binding's template literals: `items-` in `items-${align}`, `-dark`
 * in `${tone}-dark`. A piece before the `${` keeps its trailing text; one after the `}` its leading text.
 */
function gluedPieces(value: string): Array<{ text: string; side: 'prefix' | 'suffix' }> {
  const pieces: Array<{ text: string; side: 'prefix' | 'suffix' }> = []
  for (const template of value.matchAll(/`([^`]*)`/g)) {
    const body = template[1]!
    for (const before of body.matchAll(/(\S+)\$\{/g)) pieces.push({ text: before[1]!.replace(/^.*\}/, ''), side: 'prefix' })
    for (const after of body.matchAll(/\}([^\s$`{}]+)/g)) pieces.push({ text: after[1]!, side: 'suffix' })
  }
  return pieces.filter(({ text }) => text !== '' && !/['"]/.test(text))
}

function sourceFiles(folder: string, wanted: (name: string) => boolean): string[] {
  if (!existsSync(folder)) return []
  const files: string[] = []
  for (const entry of readdirSync(folder).sort()) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue
    const path = join(folder, entry)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path, wanted))
    else if (wanted(entry)) files.push(path)
  }
  return files
}
