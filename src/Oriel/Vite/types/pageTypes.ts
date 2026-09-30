import { existsSync, readdirSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import ts from 'typescript'

export interface PageTypesOptions {
  /** The application's base path. */
  root: string
  /** Where to write the declarations (resources/js/oriel/pages.d.ts). */
  output: string
  /** The app's tsconfig.json (default: <root>/tsconfig.json). */
  tsconfig?: string
  /** Folders scanned for inertia() calls, relative to root. */
  sources?: string[]
  /** Where PagePropsFrom and SharedPropsFrom are imported from. */
  frameworkModule?: string
  /** The module whose Pages and SharedProps interfaces are augmented. */
  clientModule?: string
}

export interface PageTypesResult {
  output: string
  pages: number
  warnings: string[]
}

/** One inertia() call site, reduced to the type text of its props. */
interface PageEntry {
  component: string
  type: string
}

const SOURCE_FILE = /\.(ts|tsx|mts)$/
const DECLARATION = /\.d\.(ts|mts)$/

function sourceFiles(root: string, folders: string[]): string[] {
  const files: string[] = []
  for (const folder of folders) {
    const directory = join(root, folder)
    if (!existsSync(directory)) continue
    for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !SOURCE_FILE.test(entry.name) || DECLARATION.test(entry.name)) continue
      const path = join(entry.parentPath, entry.name)
      if (!path.split(sep).includes('node_modules')) files.push(path)
    }
  }
  return files.sort()
}

/** The app's compiler options (its tsconfig), or strict ESNext defaults. */
function compilerOptions(root: string, tsconfig: string | undefined): ts.CompilerOptions {
  const file = tsconfig ?? join(root, 'tsconfig.json')
  const defaults: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    jsx: ts.JsxEmit.ReactJSX,
  }
  if (!existsSync(file)) return defaults
  const parsed = ts.getParsedCommandLineOfConfigFile(file, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })
  return { ...defaults, ...(parsed?.options ?? {}), noEmit: true }
}

/** A relative import specifier without the extension: '../../../app/Http/Controllers/PostController'. */
function specifier(from: string, file: string): string {
  const path = relative(dirname(from), file).split(sep).join('/').replace(/\.(ts|tsx|mts)$/, '')
  return path.startsWith('.') ? path : `./${path}`
}

/** Backslashes, quotes and line terminators, which would end or break a single-quoted literal (\u0027 is the quote: a bare one in the pattern trips import scanners). */
const ESCAPES: Record<string, string> = { '\\': '\\\\', "'": "\\'", '\n': '\\n', '\r': '\\r', '\u2028': '\\u2028', '\u2029': '\\u2029' }
const quote = (value: string): string => `'${value.replace(/[\\\u0027\n\r\u2028\u2029]/g, (char) => ESCAPES[char]!)}'`
const key = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : quote(name))

const isStringLiteral = (node: ts.Node | undefined): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind)

/** The name an exported class is imported by: `default` for `export default class`, else its own name. */
function exportedName(node: ts.ClassDeclaration): string | undefined {
  if (!hasModifier(node, ts.SyntaxKind.ExportKeyword)) return undefined
  return hasModifier(node, ts.SyntaxKind.DefaultKeyword) ? 'default' : node.name?.text
}

/** `inertia('X', props)`, `Inertia.render('X', props)` or `Route.inertia(uri, 'X', props)`: the component and props nodes. */
function inertiaCall(node: ts.CallExpression): { component: ts.Expression | undefined; props: ts.Expression | undefined } | undefined {
  const callee = node.expression
  if (ts.isIdentifier(callee) && callee.text === 'inertia') return { component: node.arguments[0], props: node.arguments[1] }
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
    const target = callee.expression.text
    const method = callee.name.text
    if (target === 'Inertia' && method === 'render') return { component: node.arguments[0], props: node.arguments[1] }
    if (target === 'Route' && method === 'inertia') return { component: node.arguments[1], props: node.arguments[2] }
  }
  return undefined
}

/**
 * Prints the serialized form of a props type, for call sites whose function can't be referenced (route closures).
 * Only self-contained shapes are printed (primitives, literals, arrays, plain objects, prop types); anything
 * else becomes `unknown`, so the output never names a type the declaration file can't see.
 */
class PropsPrinter {
  readonly #seen = new Set<ts.Type>()

  constructor(private readonly checker: ts.TypeChecker) {}

  object(type: ts.Type, at: ts.Node): string {
    const members = this.checker.getPropertiesOfType(type).map((property) => {
      const propertyType = this.checker.getTypeOfSymbolAtLocation(property, at)
      const kind = this.#propKind(propertyType)
      const optional = kind === 'defer' || kind === 'optional' || (property.flags & ts.SymbolFlags.Optional) !== 0
      const value = kind === undefined ? propertyType : this.#propValue(propertyType, at)
      return `${key(property.name)}${optional ? '?' : ''}: ${this.value(value, at)}`
    })
    return members.length === 0 ? 'Record<never, never>' : `{ ${members.join('; ')} }`
  }

  value(type: ts.Type, at: ts.Node): string {
    if (type.flags & ts.TypeFlags.Any || type.flags & ts.TypeFlags.Unknown) return 'unknown'
    if (type.flags & ts.TypeFlags.StringLiteral) return JSON.stringify((type as ts.StringLiteralType).value)
    if (type.flags & ts.TypeFlags.NumberLiteral) return String((type as ts.NumberLiteralType).value)
    if (type.flags & ts.TypeFlags.BooleanLiteral) return this.checker.typeToString(type)
    if (type.flags & ts.TypeFlags.String) return 'string'
    if (type.flags & ts.TypeFlags.Number) return 'number'
    if (type.flags & ts.TypeFlags.Boolean) return 'boolean'
    if (type.flags & ts.TypeFlags.Null) return 'null'
    if (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return 'undefined'
    if (type.isUnion()) {
      const parts = [...new Set(type.types.map((part) => this.value(part, at)))]
      return parts.includes('unknown') ? 'unknown' : parts.join(' | ')
    }
    if (this.#seen.has(type)) return 'unknown'
    this.#seen.add(type)
    try {
      const kind = this.#propKind(type)
      if (kind !== undefined) return this.value(this.#propValue(type, at), at)
      const symbol = type.getSymbol()
      if (symbol?.getName() === 'Date') return 'string'
      const signatures = type.getCallSignatures()
      if (signatures.length > 0) return this.value(this.#awaited(this.checker.getReturnTypeOfSignature(signatures[0]!)), at)
      const promised = this.#promised(type)
      if (promised !== undefined) return this.value(promised, at)
      if (this.checker.isArrayType(type) || this.checker.isTupleType(type)) {
        const elements = this.checker.getTypeArguments(type as ts.TypeReference)
        const element = elements.length === 0 ? 'unknown' : [...new Set(elements.map((item) => this.value(item, at)))].join(' | ')
        return `Array<${element}>`
      }
      const plain = symbol === undefined || symbol.getName() === '__object' || symbol.getName() === '__type'
      if (plain && type.flags & ts.TypeFlags.Object) return this.object(type, at)
      return 'unknown'
    } finally {
      this.#seen.delete(type)
    }
  }

  /** 'defer' | 'optional' | … for an Oriel prop type (it has a literal `kind` and a phantom `__value`). */
  #propKind(type: ts.Type): string | undefined {
    const kind = type.getProperty('kind')
    if (kind === undefined || type.getProperty('__value') === undefined) return undefined
    const kindType = this.checker.getTypeOfSymbol(kind)
    return kindType.isStringLiteral() ? kindType.value : undefined
  }

  #propValue(type: ts.Type, at: ts.Node): ts.Type {
    const value = type.getProperty('__value')!
    return this.checker.getNonNullableType(this.checker.getTypeOfSymbolAtLocation(value, at))
  }

  #promised(type: ts.Type): ts.Type | undefined {
    const then = type.getProperty('then')
    if (then === undefined) return undefined
    const awaited = this.#awaited(type)
    return awaited === type ? undefined : awaited
  }

  #awaited(type: ts.Type): ts.Type {
    return (this.checker as ts.TypeChecker & { getAwaitedType(type: ts.Type): ts.Type | undefined }).getAwaitedType(type) ?? type
  }
}

/**
 * Scans the app for inertia() calls and writes the page-prop declarations: for a controller method (or an exported
 * function) a reference to its return type, which TypeScript resolves exactly; for anything else (route closures)
 * the printed serialized props type.
 */
export async function generatePageTypes(options: PageTypesOptions): Promise<PageTypesResult> {
  const { source, pages, warnings } = renderPageTypes(options)
  await mkdir(dirname(options.output), { recursive: true })
  await writeFile(options.output, source)
  return { output: options.output, pages, warnings }
}

/** The declaration file's text for `options.output` (import paths are relative to it), without writing it. */
export function renderPageTypes(options: PageTypesOptions): { source: string; pages: number; warnings: string[] } {
  const { root, output } = options
  const frameworkModule = options.frameworkModule ?? '@orieljs/framework'
  const clientModule = options.clientModule ?? '@orieljs/inertia-client'
  const files = sourceFiles(root, options.sources ?? ['app', 'routes'])
  const program = ts.createProgram(files, compilerOptions(root, options.tsconfig))
  const checker = program.getTypeChecker()
  const printer = new PropsPrinter(checker)
  const entries: PageEntry[] = []
  const warnings: string[] = []
  let shared: string | undefined

  for (const file of files) {
    const source = program.getSourceFile(file)
    if (source === undefined) continue
    const location = (node: ts.Node) => `${relative(root, file).split(sep).join('/')}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`

    const visit = (node: ts.Node): void => {
      const exported = ts.isClassDeclaration(node) ? exportedName(node) : undefined
      if (ts.isClassDeclaration(node) && exported !== undefined) {
        const extendsMiddleware = (node.heritageClauses ?? []).some((clause) => clause.types.some((type) => type.expression.getText(source) === 'InertiaMiddleware'))
        if (extendsMiddleware && shared === undefined) shared = `SharedPropsFrom<import(${quote(specifier(output, file))}).${exported}>`
      }
      if (ts.isCallExpression(node)) {
        const call = inertiaCall(node)
        if (call !== undefined) {
          if (!isStringLiteral(call.component)) {
            warnings.push(`The page at ${location(node)} is skipped: its component name is not a string literal.`)
          } else {
            const component = call.component.text
            const reference = referenceFor(node, component, file, output, checker)
            if (reference !== undefined) entries.push({ component, type: reference })
            else {
              const props = call.props === undefined ? 'Record<never, never>' : printer.object(propsType(checker, node, call.props), call.props)
              if (props.includes('unknown')) warnings.push(`Page [${component}] at ${location(node)} has props typed as unknown: move it into a controller method for exact types.`)
              entries.push({ component, type: props })
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }

  const pages = new Map<string, string[]>()
  for (const { component, type } of entries) {
    const types = pages.get(component) ?? []
    if (!types.includes(type)) types.push(type)
    pages.set(component, types)
  }
  const names = [...pages.keys()].sort()
  const lines = [
    '// Generated by `oriel inertia:types`. Do not edit: run `oriel inertia:types` (or start Vite) again.',
    // Built by concatenation so tools that scan source for imports don't mistake this template for one.
    'import type { PagePropsFrom, SharedPropsFrom } from ' + `${quote(frameworkModule)}`,
    '',
    'declare module ' + `${quote(clientModule)} {`,
    '  interface Pages {',
    ...names.map((name) => {
      const types = pages.get(name)!
      return `    ${quote(name)}: ${types.length === 1 ? types[0] : types.map((type) => `(${type})`).join(' | ')}`
    }),
    '  }',
    ...(shared === undefined ? [] : ['  interface SharedPropsRegistry {', `    shared: ${shared}`, '  }']),
    '}',
    '',
  ]
  return { source: lines.join('\n'), pages: names.length, warnings }
}

/**
 * `PagePropsFrom<ReturnType<import('…').Controller['method']>, 'X'>` when the call is returned from a method of an
 * exported class or from an exported function whose return type contains this page; undefined otherwise.
 */
function referenceFor(call: ts.CallExpression, component: string, file: string, output: string, checker: ts.TypeChecker): string | undefined {
  let owner: ts.Node | undefined = call.parent
  while (owner !== undefined && !ts.isFunctionLike(owner)) owner = owner.parent
  if (owner === undefined) return undefined
  const signature = checker.getSignatureFromDeclaration(owner as ts.SignatureDeclaration)
  if (signature === undefined || !returnsPage(checker, checker.getReturnTypeOfSignature(signature), component)) return undefined
  const module = `import(${quote(specifier(output, file))})`
  if (ts.isMethodDeclaration(owner) && ts.isIdentifier(owner.name) && ts.isClassDeclaration(owner.parent)) {
    const exported = exportedName(owner.parent)
    if (exported === undefined || hasModifier(owner, ts.SyntaxKind.PrivateKeyword)) return undefined
    const target = hasModifier(owner, ts.SyntaxKind.StaticKeyword) ? `(typeof ${module}.${exported})` : `${module}.${exported}`
    return `PagePropsFrom<ReturnType<${target}[${quote(owner.name.text)}]>, ${quote(component)}>`
  }
  if (ts.isFunctionDeclaration(owner) && owner.name !== undefined && hasModifier(owner, ts.SyntaxKind.ExportKeyword)) {
    const name = hasModifier(owner, ts.SyntaxKind.DefaultKeyword) ? 'default' : owner.name.text
    return `PagePropsFrom<ReturnType<typeof ${module}.${name}>, ${quote(component)}>`
  }
  return undefined
}

/** The props type as inertia() inferred it (its phantom `__props`), else the widened argument type. */
function propsType(checker: ts.TypeChecker, call: ts.CallExpression, props: ts.Expression): ts.Type {
  const inferred = checker.getTypeAtLocation(call).getProperty('__props')
  if (inferred !== undefined) return checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(inferred, call))
  return checker.getWidenedType(checker.getTypeAtLocation(props))
}

/** Does the (awaited) return type include a response whose literal `component` is this page? */
function returnsPage(checker: ts.TypeChecker, type: ts.Type, component: string): boolean {
  const awaited = (checker as ts.TypeChecker & { getAwaitedType(type: ts.Type): ts.Type | undefined }).getAwaitedType(type) ?? type
  const parts = awaited.isUnion() ? awaited.types : [awaited]
  return parts.some((part) => {
    const property = part.getProperty('component')
    if (property === undefined || part.getProperty('__props') === undefined) return false
    const value = checker.getTypeOfSymbol(property)
    return value.isStringLiteral() && value.value === component
  })
}
