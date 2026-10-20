#!/usr/bin/env node
// Type-checks the TypeScript in the docs against the workspace packages. Every ts and tsx block of the Markdown files
// given (default: docs/) is compiled as part of a small app: the files in docs/fixtures, plus the block's own file (at
// its title, e.g. routes/web.ts) and the files of its hidden prelude (scripts/docs/blocks.mjs has the syntax). A block
// without a title is a snippet: the names it uses from @orieljs/framework, its contracts and the fixtures' classes are
// imported for it. A block marked `nocheck` is skipped. Usage:
//   node scripts/docs-typecheck.mjs [--fixtures=<dir>] [<file or folder>…]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { extractBlocks, splitBlock } from './docs/blocks.mjs'

const root = resolve(import.meta.dirname, '..')
const started = performance.now()
const flags = process.argv.slice(2).filter((arg) => arg.startsWith('--'))
const inputs = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const fixturesFlag = flags.find((flag) => flag.startsWith('--fixtures='))
const fixturesDir = resolve(fixturesFlag ? fixturesFlag.slice('--fixtures='.length) : join(root, 'docs/fixtures'))
// The blocks' files live under the repository root (so node_modules resolves) in a folder that only exists in memory.
const virtualRoot = join(root, '.docs-check')

/** The compiler options of a generated app (templates/base/tsconfig.json), and of its kits' browser code. */
const server = {
  target: 'ES2023', lib: ['ES2023'], module: 'ESNext', moduleResolution: 'bundler', types: ['node'],
  strict: true, noUncheckedIndexedAccess: true, noImplicitOverride: true, verbatimModuleSyntax: true,
  experimentalDecorators: false, skipLibCheck: true, noEmit: true, jsx: 'react-jsx', jsxImportSource: '@orieljs/framework',
  allowImportingTsExtensions: true, customConditions: ['oriel-source'],
}
const browser = { ...server, lib: ['ES2023', 'DOM', 'DOM.Iterable'], types: ['vite/client'] }
const profiles = {
  server,
  react: { ...browser, jsxImportSource: 'react' },
  solid: { ...browser, jsx: 'preserve', jsxImportSource: 'solid-js' },
  angular: { ...browser, jsx: undefined, jsxImportSource: undefined, experimentalDecorators: true, useDefineForClassFields: false },
  browser,
}
const shims = `declare module '*.vue' {\n  const component: import('vue').Component\n  export default component\n}\ndeclare module '*.svelte' {\n  const component: import('svelte').Component\n  export default component\n}\n`

/** Server code, or the kit whose browser code a file is (files under resources/js/), from what it imports. */
function profileOf(path, text) {
  if (!path.startsWith('resources/js/')) return 'server'
  const kit = /from '(?:@orieljs\/inertia-(react|solid|angular)|@angular\/core|solid-js|react)'/.exec(text)
  if (!kit) return 'browser'
  return kit[1] ?? (kit[0].includes('@angular') ? 'angular' : kit[0].includes('solid') ? 'solid' : 'react')
}

/** A global augmentation would change every other block of its program, so such a block gets a program of its own. */
const isolates = (text) => /declare\s+global\b|declare\s+module\s+['"][^.'"]/.test(text)

function markdownFiles(path) {
  if (statSync(path).isFile()) return [path]
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name)
    if (entry.isDirectory()) return full === fixturesDir || entry.name === 'node_modules' ? [] : markdownFiles(full)
    return entry.name.endsWith('.md') ? [full] : []
  })
}

function fixtureFiles(dir, base = dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return fixtureFiles(full, base)
    return /\.tsx?$/.test(entry.name) ? [{ path: relative(base, full).split(sep).join('/'), text: readFileSync(full, 'utf8') }] : []
  })
}

/** The names a fixture file exports, and whether each is a type only. */
function exportsOf(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.ES2023, false, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const names = []
  for (const statement of file.statements) {
    const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!exported) continue
    const typeOnly = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.push({ name: declaration.name.text, typeOnly })
    } else if (statement.name && ts.isIdentifier(statement.name)) names.push({ name: statement.name.text, typeOnly })
  }
  return names
}

/** The identifiers a snippet uses without declaring or importing them. */
function freeNames(text, tsx) {
  const file = ts.createSourceFile('snippet', text, ts.ScriptTarget.ES2023, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const declared = new Set()
  const used = new Set()
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      const isName = parent && 'name' in parent && parent.name === node
      if (isName && (ts.isImportSpecifier(parent) || ts.isNamespaceImport(parent) || ts.isImportClause(parent) || ts.isVariableDeclaration(parent) || ts.isBindingElement(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) || ts.isEnumDeclaration(parent) || ts.isTypeParameterDeclaration(parent))) declared.add(node.text)
      else if (!(isName && (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isJsxAttribute(parent) || ts.isEnumMember(parent))) && !(ts.isQualifiedName(parent) && parent.right === node)) used.add(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return [...used].filter((name) => !declared.has(name))
}

// Parsed files outside the docs app, shared by the programs of one profile (as the language service shares them).
const parsed = new Map()

/** Reads the real file system, overlaid with the in-memory files; '@/…' resolves to the block's resources/js. */
function createHost(options, files, profile) {
  const host = ts.createCompilerHost(options, true)
  const resolutions = ts.createModuleResolutionCache(root, (name) => name, options)
  const directories = new Set()
  for (const path of files.keys()) for (let dir = dirname(path); dir.startsWith(virtualRoot); dir = dirname(dir)) directories.add(dir)
  const { fileExists, readFile, directoryExists, getSourceFile, realpath } = host
  host.fileExists = (path) => files.has(path) || fileExists.call(host, path)
  host.readFile = (path) => files.get(path) ?? readFile.call(host, path)
  host.directoryExists = (path) => directories.has(path) || directoryExists.call(host, path)
  host.realpath = (path) => (files.has(path) || directories.has(path) ? path : realpath.call(host, path))
  host.getSourceFile = (path, language, ...rest) => {
    if (files.has(path)) return ts.createSourceFile(path, files.get(path), language, true)
    const key = `${profile}\0${path}`
    if (!parsed.has(key)) parsed.set(key, getSourceFile.call(host, path, language, ...rest))
    return parsed.get(key)
  }
  host.resolveModuleNameLiterals = (literals, containing, redirected, compilerOptions) =>
    literals.map((literal) => {
      let name = literal.text
      const block = containing.startsWith(virtualRoot) ? containing.slice(virtualRoot.length + 1).split('/').slice(0, 2).join('/') : undefined
      if (block !== undefined && name.startsWith('@/')) name = join(virtualRoot, block, 'resources/js', name.slice(2))
      return ts.resolveModuleName(name, containing, compilerOptions, host, resolutions, redirected)
    })
  return host
}

const optionsOf = (profile) => ts.convertCompilerOptionsFromJson(Object.fromEntries(Object.entries(profiles[profile]).filter(([, v]) => v !== undefined)), root).options

/** The runtime and type exports of @orieljs/framework and its contracts, read once from a small program. */
function frameworkExports() {
  const options = optionsOf('server')
  const path = join(virtualRoot, 'exports.ts')
  const files = new Map([[path, "import * as Framework from '@orieljs/framework'\nimport * as Contracts from '@orieljs/framework/contracts'\nexport { Framework, Contracts }\n"]])
  const host = createHost(options, files, 'server')
  const program = ts.createProgram({ rootNames: [path], options, host })
  const checker = program.getTypeChecker()
  const names = new Map()
  for (const specifier of ['@orieljs/framework', '@orieljs/framework/contracts']) {
    const resolved = ts.resolveModuleName(specifier, path, options, host).resolvedModule
    const file = resolved && program.getSourceFile(resolved.resolvedFileName)
    const symbol = file && checker.getSymbolAtLocation(file)
    if (!symbol) throw new Error(`Can't read the exports of ${specifier}`)
    for (const exported of checker.getExportsOfModule(symbol)) {
      if (names.has(exported.name)) continue
      const target = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
      names.set(exported.name, { from: specifier, typeOnly: !(target.flags & ts.SymbolFlags.Value) })
    }
  }
  return names
}

/** A path for the messages: relative to the working directory when it is inside it. */
const shortPath = (path) => {
  const short = relative(process.cwd(), path)
  return short === '' || short.startsWith('..') ? path : short
}
const fixtures = fixtureFiles(fixturesDir)
const fixtureNames = new Map()
for (const fixture of fixtures) {
  if (fixture.path.endsWith('.d.ts')) continue
  for (const { name, typeOnly } of exportsOf(fixture.path, fixture.text)) fixtureNames.set(name, { from: `./${fixture.path.replace(/\.tsx?$/, '')}`, typeOnly })
}

const problems = []
const units = []
let skipped = 0
let pageCount = 0
for (const input of inputs.length > 0 ? inputs : [join(root, 'docs')]) {
  for (const markdown of markdownFiles(resolve(input))) {
    pageCount++
    const name = shortPath(markdown)
    for (const block of extractBlocks(readFileSync(markdown, 'utf8'))) {
      if (block.unknown.length > 0) problems.push(`${name}:${block.line} - unknown fence attribute ${block.unknown.map((w) => `"${w}"`).join(', ')}`)
      if (block.lang !== 'ts' && block.lang !== 'tsx') continue
      if (block.nocheck) {
        skipped++
        continue
      }
      const split = splitBlock(block)
      for (const problem of split.problems) problems.push(`${name}:${block.line} - ${problem}`)
      units.push({ markdown: name, block, files: split.files })
    }
  }
}

const frameworkNames = frameworkExports()

/** Prepends the imports a snippet needs (mapped to the block's opening fence line). */
function withImports(unit) {
  const own = unit.files[0]
  if (unit.block.title !== undefined) return
  const text = own.lines.map((line) => line.text).join('\n')
  const imports = new Map()
  for (const name of freeNames(text, own.path.endsWith('x'))) {
    const found = fixtureNames.get(name) ?? frameworkNames.get(name)
    if (!found) continue
    const list = imports.get(found.from) ?? []
    list.push(found.typeOnly ? `type ${name}` : name)
    imports.set(found.from, list)
  }
  const lines = [...imports].map(([from, list]) => ({ text: `import { ${list.join(', ')} } from '${from}'`, md: unit.block.line }))
  own.lines.unshift(...lines, { text: 'export {}', md: unit.block.line })
}

const groups = new Map()
units.forEach((unit, index) => {
  withImports(unit)
  const text = unit.files.map((file) => file.lines.map((line) => line.text).join('\n')).join('\n')
  const profile = profileOf(unit.files[0].path, text)
  const key = isolates(text) ? `${profile}:${index}` : profile
  unit.dir = join(virtualRoot, `b${index}`, 'app')
  const group = groups.get(key) ?? { profile, units: [] }
  group.units.push(unit)
  groups.set(key, group)
})
// The fixtures are checked once, on their own: server code with the server options, browser code with the browser's.
for (const profile of ['server', 'browser']) {
  const own = fixtures.filter((fixture) => (profile === 'browser') === fixture.path.startsWith('resources/js/'))
  if (own.length === 0) continue
  const group = groups.get(`fixtures:${profile}`) ?? { profile, units: [] }
  group.units.push({ markdown: shortPath(fixturesDir), fixtures: true, dir: join(virtualRoot, `f-${profile}`, 'app'), files: own.map((f) => ({ path: f.path, lines: f.text.split('\n').map((text, i) => ({ text, md: i + 1 })) })) })
  groups.set(`fixtures:${profile}`, group)
}

const diagnostics = []
for (const { profile, units: members } of groups.values()) {
  const options = optionsOf(profile)
  const files = new Map()
  const rootNames = []
  const owners = new Map()
  for (const unit of members) {
    const own = new Set(unit.files.map((file) => file.path))
    for (const file of unit.files) {
      const path = join(unit.dir, file.path)
      files.set(path, file.lines.map((line) => line.text).join('\n'))
      rootNames.push(path)
      owners.set(path, { unit, file })
    }
    if (unit.fixtures) continue
    for (const fixture of fixtures) {
      if (own.has(fixture.path)) continue
      const path = join(unit.dir, fixture.path)
      files.set(path, fixture.text)
      if (fixture.path.endsWith('.d.ts')) rootNames.push(path)
    }
    if (profile !== 'server') {
      files.set(join(unit.dir, 'shims.d.ts'), shims)
      rootNames.push(join(unit.dir, 'shims.d.ts'))
    }
  }
  const host = createHost(options, files, profile)
  const program = ts.createProgram({ rootNames, options, host })
  for (const diagnostic of [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()]) diagnostics.push({ text: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'), where: `(${profile} options)` })
  for (const [path, { unit, file }] of owners) {
    const source = program.getSourceFile(path)
    if (!source) continue
    for (const diagnostic of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
      const { line, character } = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
      const at = file.lines[line] ?? file.lines.at(-1)
      const where = unit.fixtures ? `${unit.markdown}/${file.path}:${at.md}:${character + 1}` : `${unit.markdown}:${at.md}:${character + 1 + unit.block.column}`
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      diagnostics.push({ where, text: `error TS${diagnostic.code}: ${message}${unit.fixtures || file === unit.files[0] ? '' : ` (in the hidden file ${file.path})`}`, code: at.text })
    }
  }
}

for (const problem of problems) console.error(problem)
for (const { where, text, code } of diagnostics) console.error(`${where} - ${text}${code === undefined ? '' : `\n    ${code.trim()}`}`)
const seconds = ((performance.now() - started) / 1000).toFixed(1)
const counted = `${units.length} TypeScript block${units.length === 1 ? '' : 's'} in ${pageCount} file${pageCount === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} marked nocheck)` : ''}`
if (problems.length + diagnostics.length > 0) {
  console.error(`\nDocs: ${problems.length + diagnostics.length} problem${problems.length + diagnostics.length === 1 ? '' : 's'} in ${counted}, ${seconds}s`)
  process.exit(1)
}
console.log(`Docs: ${counted} type-check, ${seconds}s`)
