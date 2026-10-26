import ts from 'typescript'
import { ruleSegments } from './rules'

/**
 * A string Oriel reads at run time, found from the syntax tree: only inside the calls, objects and attributes where
 * Oriel reads it, never in other strings. Ranges are offsets in the source; `text` is what the string holds so far.
 */
export type OrielContext =
  /** One rule: `max:255` → `max`, the range is the name's. `parameter` is the one under the cursor, when it is after the `:`. */
  | { kind: 'rule'; segment: string; range: [number, number]; parameter: { text: string; range: [number, number] } | null }
  | { kind: 'config' | 'env' | 'view' | 'route' | 'inertia'; text: string; range: [number, number] }
  /** `component` is the class's name when the attribute sits in a Live component, else `null`. */
  | { kind: 'live-action' | 'live-property'; text: string; range: [number, number]; component: string | null }

const FRAMEWORK = '@orieljs/framework'

/** Config's getters that take a key. */
const CONFIG_GETTERS = new Set(['get', 'has', 'string', 'integer', 'float', 'boolean', 'array'])

/** Live's `o:` directives whose value is neither an action nor a property (`o:model` takes a property, `o:poll` and events an action). */
const OTHER_DIRECTIVES = new Set(['loading', 'target', 'navigate', 'offline', 'key', 'confirm', 'announce'])

/** A string found in an Oriel place: its content's range (inside the quotes) and what it is. */
interface Candidate {
  kind: 'rules' | 'rule-item' | 'config' | 'env' | 'view' | 'route' | 'inertia' | 'live-action' | 'live-property'
  start: number
  end: number
  component: string | null
}

/** The context at `offset` (a cursor inside a string), if the string is one Oriel reads. */
export function contextAt(source: string, fileName: string, offset: number): OrielContext | undefined {
  const found = candidates(source, fileName).find((candidate) => candidate.start <= offset && offset <= candidate.end)
  if (!found) return undefined
  if (found.kind !== 'rules' && found.kind !== 'rule-item') return textContext(found, source)
  const content = source.slice(found.start, found.end)
  const relative = offset - found.start
  const from = found.kind === 'rules' && relative > 0 ? content.lastIndexOf('|', relative - 1) + 1 : 0
  const pipe = found.kind === 'rules' ? content.indexOf('|', relative) : -1
  const to = pipe === -1 ? content.length : pipe
  const part = content.slice(from, to)
  const colon = part.indexOf(':')
  const name = colon === -1 ? part : part.slice(0, colon)
  const start = found.start + from
  if (colon === -1 || relative < from + colon + 1) return { kind: 'rule', segment: name, range: [start, start + name.length], parameter: null }
  // The parameter under the cursor: parameters split on `,`, except a pattern's (parse.ts's splitParameters()).
  const first = from + colon + 1
  const whole = name === 'regex' || name === 'not_regex'
  const itemFrom = whole ? first : Math.max(first, content.lastIndexOf(',', relative - 1) + 1)
  const comma = whole ? -1 : content.indexOf(',', relative)
  const itemTo = comma === -1 || comma > to ? to : comma
  return {
    kind: 'rule',
    segment: name,
    range: [start, start + name.length],
    parameter: { text: content.slice(itemFrom, itemTo), range: [found.start + itemFrom, found.start + itemTo] },
  }
}

/** Every Oriel string in a file, in source order, one context per rule of a rule string (for warnings). */
export function contextsIn(source: string, fileName: string): OrielContext[] {
  return candidates(source, fileName)
    .sort((a, b) => a.start - b.start)
    .flatMap((found): OrielContext[] => {
      const content = source.slice(found.start, found.end)
      if (found.kind === 'rules') {
        return ruleSegments(content).map(({ name, range }) => ({
          kind: 'rule',
          segment: name,
          range: [found.start + range[0], found.start + range[0] + name.length],
          parameter: null,
        }))
      }
      if (found.kind === 'rule-item') {
        const name = content.split(':', 1)[0]!
        return name === '' ? [] : [{ kind: 'rule', segment: name, range: [found.start, found.start + name.length], parameter: null }]
      }
      return [textContext(found, source)]
    })
}

function textContext(found: Candidate, source: string): OrielContext {
  const text = source.slice(found.start, found.end)
  const range: [number, number] = [found.start, found.end]
  if (found.kind === 'live-action' || found.kind === 'live-property') return { kind: found.kind, text, range, component: found.component }
  return { kind: found.kind as 'config' | 'env' | 'view' | 'route' | 'inertia', text, range }
}

/** The class a node sits in: its name, and the framework class it extends (`Component`, `FormRequest`, `Mailable`, …). */
interface EnclosingClass {
  name: string | null
  base: string | null
}

function candidates(source: string, fileName: string): Candidate[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKind(fileName))
  const { named, namespaces } = frameworkImports(file)
  const found: Candidate[] = []

  /** The framework export an expression names: `config` (imported, maybe renamed) or `oriel.config` (a namespace). */
  const frameworkName = (node: ts.Expression): string | undefined => {
    if (ts.isIdentifier(node)) return named.get(node.text)
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && namespaces.has(node.expression.text)) return node.name.text
    return undefined
  }

  const addString = (node: ts.Node | undefined, kind: Candidate['kind'], component: string | null = null) => {
    if (!node) return
    const literal = unwrap(node)
    if (!ts.isStringLiteral(literal) && !ts.isNoSubstitutionTemplateLiteral(literal)) return
    const begin = literal.getStart(file)
    const quote = source[begin]
    const closed = literal.end - begin >= 2 && source[literal.end - 1] === quote
    found.push({ kind, start: begin + 1, end: closed ? literal.end - 1 : literal.end, component })
  }

  const addRules = (node: ts.Node | undefined) => {
    const object = node && unwrap(node)
    if (!object || !ts.isObjectLiteralExpression(object)) return
    for (const property of object.properties) {
      if (!ts.isPropertyAssignment(property)) continue
      const value = unwrap(property.initializer)
      if (ts.isArrayLiteralExpression(value)) for (const item of value.elements) addString(item, 'rule-item')
      else addString(value, 'rules')
    }
  }

  const visit = (node: ts.Node, enclosing: EnclosingClass | undefined): void => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const cls = { name: node.name?.text ?? null, base: baseOf(node, frameworkName) }
      classMembers(node, cls)
      ts.forEachChild(node, (child) => visit(child, cls))
      return
    }
    if (ts.isCallExpression(node)) call(node, enclosing)
    if (ts.isJsxAttribute(node)) attribute(node, enclosing)
    ts.forEachChild(node, (child) => visit(child, enclosing))
  }

  const classMembers = (node: ts.ClassLikeDeclaration, cls: EnclosingClass) => {
    for (const member of node.members) {
      const name = member.name && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ? member.name.text : undefined
      if (cls.base === 'FormRequest' && name === 'rules' && ts.isMethodDeclaration(member)) {
        for (const value of returned(member)) addRules(value)
      }
      if (cls.base === 'Mailable' && name === 'content' && ts.isMethodDeclaration(member)) {
        for (const value of returned(member)) {
          const object = unwrap(value)
          if (!ts.isObjectLiteralExpression(object)) continue
          for (const property of object.properties) {
            const key = property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : undefined
            if (ts.isPropertyAssignment(property) && (key === 'view' || key === 'text')) addString(property.initializer, 'view')
          }
        }
      }
      if (cls.base === 'Component' && name === 'layout' && ts.isPropertyDeclaration(member) && isStatic(member)) addString(member.initializer, 'view')
    }
  }

  const call = (node: ts.CallExpression, enclosing: EnclosingClass | undefined) => {
    const [first, second] = node.arguments
    const helper = frameworkName(node.expression)
    if (helper === 'config' || helper === 'env' || helper === 'view' || helper === 'route' || helper === 'inertia') {
      addString(first, helper)
      return
    }
    if (!ts.isPropertyAccessExpression(node.expression)) return
    const method = node.expression.name.text
    const target = node.expression.expression
    if (target.kind === ts.SyntaxKind.ThisKeyword) {
      if (enclosing?.base === 'Component' && method === 'validate') addRules(first)
      if (enclosing?.base === 'Component' && method === 'redirectRoute') addString(first, 'route')
      if (enclosing?.base === 'Mailable' && (method === 'view' || method === 'text')) addString(first, 'view')
      return
    }
    const facade = frameworkName(target)
    if (facade === 'Config' && CONFIG_GETTERS.has(method)) addString(first, 'config')
    else if (facade === 'View' && method === 'make') addString(first, 'view')
    else if (facade === 'Validator' && method === 'make') addRules(second)
    else if (ts.isCallExpression(target)) {
      const made = frameworkName(target.expression)
      if (made === 'request' && method === 'validate') addRules(first)
      if (made === 'redirect' && method === 'route') addString(first, 'route')
    }
  }

  const attribute = (node: ts.JsxAttribute, enclosing: EnclosingClass | undefined) => {
    if (!ts.isJsxNamespacedName(node.name) || node.name.namespace.text !== 'o' || !node.initializer) return
    const directive = node.name.name.text.split('-')[0]!
    if (OTHER_DIRECTIVES.has(directive)) return
    const component = enclosing?.base === 'Component' ? enclosing.name : null
    addString(node.initializer, directive === 'model' ? 'live-property' : 'live-action', component)
  }

  visit(file, undefined)
  return found
}

/** The names `@orieljs/framework` is imported under: `{ config as cfg }` maps cfg → config; `* as oriel` is a namespace. */
function frameworkImports(file: ts.SourceFile): { named: Map<string, string>; namespaces: Set<string> } {
  const named = new Map<string, string>()
  const namespaces = new Set<string>()
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (statement.moduleSpecifier.text !== FRAMEWORK) continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly || !clause.namedBindings) continue
    if (ts.isNamespaceImport(clause.namedBindings)) namespaces.add(clause.namedBindings.name.text)
    else for (const element of clause.namedBindings.elements) if (!element.isTypeOnly) named.set(element.name.text, (element.propertyName ?? element.name).text)
  }
  return { named, namespaces }
}

/**
 * The framework class a class extends, by its exported name, also through mixins: `WithPagination(Component)` and
 * `WithFileUploads(WithPagination(Component))` extend Component.
 */
function baseOf(node: ts.ClassLikeDeclaration, frameworkName: (node: ts.Expression) => string | undefined): string | null {
  const resolve = (expression: ts.Expression): string | null => {
    const name = frameworkName(expression)
    if (name) return name
    if (!ts.isCallExpression(expression)) return null
    for (const argument of expression.arguments) {
      const base = resolve(argument)
      if (base) return base
    }
    return null
  }
  for (const clause of node.heritageClauses ?? []) {
    if (clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types[0]) return resolve(clause.types[0].expression)
  }
  return null
}

/** What a method returns: the expressions of its return statements, not those of functions inside it. */
function returned(method: ts.MethodDeclaration): ts.Expression[] {
  const values: ts.Expression[] = []
  const walk = (node: ts.Node): void => {
    if (ts.isReturnStatement(node)) {
      if (node.expression) values.push(node.expression)
      return
    }
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    ts.forEachChild(node, walk)
  }
  if (method.body) ts.forEachChild(method.body, walk)
  return values
}

/** An expression without what changes only its type: parentheses, `as const`, `satisfies`, `!`. */
function unwrap(node: ts.Node): ts.Node {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    node = node.expression
  }
  return node
}

const isStatic = (member: ts.PropertyDeclaration) => member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) ?? false

function scriptKind(fileName: string): ts.ScriptKind {
  if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (fileName.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.[cm]?js$/.test(fileName)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}
