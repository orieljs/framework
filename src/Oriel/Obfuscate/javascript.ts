import { replaceSelectorClasses, unescapeCssName } from './css'
import { decodeEntities, replaceHtmlClasses } from './html'

/** An ESTree node, as Vite's and Rollup's parsers give it: a type, its offsets, and its fields. */
export interface AstNode {
  type: string
  start: number
  end: number
  [field: string]: unknown
}

export type Parse = (code: string) => AstNode

/** A change to a module's code: `text` replaces `code.slice(start, end)`. */
export interface Edit {
  start: number
  end: number
  text: string
}

export interface MarkOptions {
  /** The module's name in warnings. */
  file: string
  /** Eight letters and digits that set this build's marks apart from any other text. */
  nonce: string
}

/** A string that reads like class names but sits where the build renames none: a warning once the CSS's names are known. */
export interface Suspect {
  /** Its names: the warning stands if the CSS renames every one. */
  classes: string[]
  warning: string
}

/** Functions whose arguments are class names: clsx and its kin, Vue's normalizeClass, Svelte's clsx. */
const CLASS_HELPERS = new Set(['clsx', 'cn', 'cx', 'classnames', 'classNames', 'normalizeClass', 'twMerge', 'twJoin'])
/** Methods that hand back the classes they're given: `[...].filter(Boolean).join(' ')`, `` `…`.trim() ``. */
const PASS_THROUGH = new Set(['join', 'filter', 'concat', 'flat', 'trim', 'trimStart', 'trimEnd'])
/** Memos whose function's result is the value: React's useMemo, Vue's computed, Svelte's derived, Solid's createMemo. */
const MEMOS = new Set(['useMemo', 'computed', 'derived', 'createMemo'])
/** Vue's refs and their reads, whose first argument is the value. */
const REFS = new Set(['ref', 'shallowRef', 'unref', 'toValue'])
/** Properties that hold classes: `class`, `className`, and by convention `swatchClass`, `activeClassName`, `iconClasses`, `"active-class"`. */
const CLASS_PROPERTY = /^(class|className)$|[a-z0-9]Class(Name|es)?$|.-class$/
/** Variables that hold classes: those properties' names, and `classes`. */
const CLASS_VARIABLE = /^(class|className|classes)$|[a-z0-9]Class(Name|es)?$/
/** DOM methods that take a selector: its class selectors are renamed. */
const SELECTOR_METHODS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches'])
/** Where a module may mention a class, cheaply: a module with none of these isn't parsed. */
const MENTIONS = /class|clsx|querySelector|closest|matches|\bcn\b|\bcx\b|twMerge|twJoin|consts|hostAttrs/i

/**
 * Marks the class names a module's compiled code puts in class positions, before the class map exists: `className`
 * and `class` props, `classList` calls, clsx-like helpers, Vue's `normalizeClass`, Svelte's `set_class`, Solid's
 * `className` and `classList`, Angular's `consts` and `classProp`, and `class` attributes in HTML strings. Each name
 * becomes `@nonce{name}nonce@`, which `replaceClassMarks` swaps for its short name once the CSS is built. A class
 * value is followed to its strings: through variables, lists joined by hand, templates, functions, tables and memos in
 * the module. A name built from pieces (`` `btn-${variant}` ``), or a value made by code the build can't follow, can't
 * be renamed: it is left as it is and listed in the warnings. Strings elsewhere that read like class names are
 * suspects, listed once the CSS shows they are its names.
 */
export function markClassNames(code: string, parse: Parse, options: MarkOptions): { edits: Edit[]; warnings: string[]; suspects: Suspect[] } {
  if (!MENTIONS.test(code)) return { edits: [], warnings: [], suspects: quotedSuspects(code, options.file) }
  return new Marker(code, parse(code), options).run()
}

/** The warnings of the suspects whose names the CSS renames: `map` holds the names that are renamed. */
export function suspectWarnings(suspects: Suspect[], map: Record<string, string>): string[] {
  return suspects.filter((suspect) => suspect.classes.every((name) => Object.hasOwn(map, name))).map((suspect) => suspect.warning)
}

/** Swaps each mark for the name's short name, or back to the name as written when the CSS doesn't use it. */
export function replaceClassMarks(code: string, map: Record<string, string>, nonce: string): string {
  return code.replace(markPattern(nonce), (_, raw: string) => markReplacement(raw, map))
}

/** The marks of one build: `@nonce{name}nonce@`, the name inside. */
export function markPattern(nonce: string): RegExp {
  return new RegExp(`@${nonce}\\{([\\s\\S]*?)\\}${nonce}@`, 'g')
}

/**
 * What a mark's name becomes: its short name, or the name as written. The name is as the code spells it, so string
 * escapes (`\'`), HTML entities (`&amp;`) and CSS escapes (`md\:flex`, in a selector) are undone to look it up.
 */
export function markReplacement(raw: string, map: Record<string, string>): string {
  const name = unescapeJs(raw)
  return map[name] ?? map[decodeEntities(name)] ?? map[unescapeCssName(name)] ?? raw
}

/** Marks and replaces in one go, for a module whose map is already known. */
export function rewriteJavaScript(code: string, map: Record<string, string>, parse: Parse, file = 'module.js'): { code: string; warnings: string[] } {
  const nonce = 'oc' + Math.random().toString(36).slice(2, 8).padEnd(6, '0')
  const { edits, warnings, suspects } = markClassNames(code, parse, { file, nonce })
  return { code: replaceClassMarks(applyEdits(code, edits), map, nonce), warnings: [...warnings, ...suspectWarnings(suspects, map)] }
}

/** Applies edits that don't overlap. */
export function applyEdits(code: string, edits: Edit[]): string {
  let out = ''
  let last = 0
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    out += code.slice(last, edit.start) + edit.text
    last = edit.end
  }
  return out + code.slice(last)
}

type Node = AstNode

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'
const isString = (node: unknown): node is Node & { value: string } => isNode(node) && node.type === 'Literal' && typeof node.value === 'string'
const isFunction = (node: Node) => node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'

/** A property's or a member's plain name: `className`, `"class"`, `set_class`. */
function nameOf(node: unknown): string | undefined {
  if (!isNode(node)) return undefined
  if (node.type === 'Identifier' || node.type === 'PrivateIdentifier') return node.name as string
  if (isString(node)) return node.value
  return undefined
}

class Marker {
  readonly #edits: Edit[] = []
  readonly #warnings: string[] = []
  /** Nodes already marked, by start offset, so a value two rules reach is marked once. */
  readonly #done = new Set<number>()
  /** Strings inside values the build couldn't follow, by start offset: listed already, so no suspects. */
  readonly #listed = new Set<number>()
  /** Imported bindings: local name → imported name. */
  readonly #imports = new Map<string, string>()
  /** Each node's parent, to find the scope a name is declared in. */
  readonly #parents = new Map<Node, Node>()
  /** Every string in the module, in order: suspects, unless a rule marked or listed them. */
  readonly #strings: Node[] = []

  constructor(
    private readonly code: string,
    private readonly ast: Node,
    private readonly options: MarkOptions,
  ) {}

  run(): { edits: Edit[]; warnings: string[]; suspects: Suspect[] } {
    for (const statement of (this.ast.body as Node[] | undefined) ?? []) {
      if (statement.type !== 'ImportDeclaration') continue
      for (const specifier of statement.specifiers as Node[]) {
        const local = nameOf(specifier.local)
        if (local === undefined) continue
        this.#imports.set(local, specifier.type === 'ImportSpecifier' ? (nameOf(specifier.imported) ?? local) : local)
      }
    }
    this.#index(this.ast)
    this.#walk(this.ast)
    const suspects: Suspect[] = []
    for (const node of this.#strings) {
      if (this.#done.has(node.start) || this.#listed.has(node.start)) continue
      // A tagged template's text cooks to null when its escapes are invalid (String.raw`\d`): its raw text then.
      const text = (node.quasis as Node[] | undefined)?.[0]?.value as { raw: string; cooked: string | null } | undefined
      const classes = suspectClasses(isString(node) ? node.value : (text?.cooked ?? text?.raw ?? ''))
      if (classes !== undefined) suspects.push({ classes, warning: `${this.#where(node)} reads like class names, outside any class value` })
    }
    return { edits: this.#edits, warnings: this.#warnings, suspects }
  }

  #index(node: Node): void {
    if (isString(node) || (node.type === 'TemplateLiteral' && (node.expressions as Node[]).length === 0)) this.#strings.push(node)
    for (const [key, value] of Object.entries(node)) {
      if (key === 'type' || key === 'start' || key === 'end') continue
      for (const child of Array.isArray(value) ? value : [value]) {
        if (!isNode(child)) continue
        this.#parents.set(child, node)
        this.#index(child)
      }
    }
  }

  #walk(node: Node): void {
    this.#visit(node)
    for (const [key, value] of Object.entries(node)) {
      if (key === 'type' || key === 'start' || key === 'end') continue
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) this.#walk(child)
      } else if (isNode(value)) {
        this.#walk(value)
      }
    }
  }

  #visit(node: Node): void {
    if (node.type === 'Property' && node.computed !== true) this.#property(node)
    else if (node.type === 'Property' && isString(node.key)) this.#property(node)
    else if (node.type === 'CallExpression') this.#call(node)
    else if (node.type === 'AssignmentExpression' && node.operator === '=' && /^(className|class)$/.test(nameOf((node.left as Node).property) ?? '')) {
      if ((node.left as Node).type === 'MemberExpression') this.#value(node.right as Node)
    } else if (node.type === 'VariableDeclarator' && CLASS_VARIABLE.test(nameOf(node.id) ?? '') && isNode(node.init)) this.#value(node.init)
    else if (isString(node) && node.value.includes('class') && node.value.includes('<')) this.#htmlString(node)
    else if (node.type === 'TemplateLiteral') this.#htmlTemplate(node)
  }

  #property(node: Node): void {
    const key = nameOf(node.key)
    const value = node.value as Node
    if (key !== undefined && CLASS_PROPERTY.test(key)) {
      if (node.kind === 'get' || (node.method === true && isFunction(value))) this.#returns(value)
      else this.#value(value)
    } else if (key === 'classList' && value.type === 'ObjectExpression') {
      this.#keys(value)
    } else if (key === 'consts' || key === 'hostAttrs') {
      this.#angularAttributes(value, key === 'hostAttrs')
    }
  }

  #call(node: Node): void {
    const callee = node.callee as Node
    const args = (node.arguments as Node[]).filter(isNode)
    const name = this.#calleeName(callee)
    if (callee.type === 'MemberExpression' && nameOf((callee.object as Node).property) === 'classList') {
      if (name === 'toggle') this.#value(args[0])
      else if (name === 'add' || name === 'remove' || name === 'contains' || name === 'replace') for (const arg of args) this.#value(arg)
      return
    }
    if (name === undefined) return
    if (name === 'setAttribute' && isString(args[0]) && args[0].value === 'class') this.#value(args[1])
    else if (SELECTOR_METHODS.has(name) && callee.type === 'MemberExpression') this.#selector(args[0])
    else if (name === 'getElementsByClassName' && callee.type === 'MemberExpression') this.#value(args[0])
    else if (CLASS_HELPERS.has(name)) for (const arg of args) this.#value(arg)
    else if (name === 'set_class') {
      this.#value(args[2])
      if (args[5]?.type === 'ObjectExpression') this.#keys(args[5])
    } else if (name === 'toggle_class') this.#value(args[1])
    else if ((name === 'className' || name === 'classList') && this.#isSolid(callee)) {
      if (name === 'className') this.#value(args[1])
      else if (args[1]?.type === 'ObjectExpression') this.#keys(args[1])
    } else if (name === 'ɵɵclassProp' || name === 'ɵɵclassMap') this.#value(args[0])
    else if (/^ɵɵclassMapInterpolate/.test(name)) this.#pieces(args, node)
  }

  /** `clsx`, `$.set_class`, `i0.ɵɵclassProp`, `_$className` (Solid's `className`, imported under another name). */
  #calleeName(callee: Node): string | undefined {
    if (callee.type === 'Identifier') return this.#imports.get(callee.name as string) ?? (callee.name as string)
    if (callee.type === 'MemberExpression' && callee.computed !== true) return nameOf(callee.property)
    if (callee.type === 'SequenceExpression') {
      // `(0, _clsx.default)(...)`, as CommonJS interop calls it.
      const last = (callee.expressions as Node[]).at(-1)
      return last === undefined ? undefined : this.#calleeName(last)
    }
    return undefined
  }

  /** Solid's `className` and `classList` come from solid-js/web; a function of the same name elsewhere is no helper. */
  #isSolid(callee: Node): boolean {
    return callee.type === 'Identifier' && this.#importedFrom(callee.name as string, 'solid-js')
  }

  /** Svelte's `$.get` and `$.state`, on the namespace its compiler imports. */
  #isSvelte(callee: Node): boolean {
    const object = callee.type === 'MemberExpression' ? (callee.object as Node) : undefined
    return object?.type === 'Identifier' && this.#importedFrom(object.name as string, 'svelte')
  }

  #importedFrom(local: string, source: string): boolean {
    for (const statement of (this.ast.body as Node[] | undefined) ?? []) {
      if (statement.type !== 'ImportDeclaration' || !String((statement.source as Node).value).startsWith(source)) continue
      if ((statement.specifiers as Node[]).some((specifier) => nameOf(specifier.local) === local)) return true
    }
    return false
  }

  /**
   * A class value: a string, the whole values in a template or a sum, both branches of a choice, an array, a helper
   * call, a list joined by hand, a function's results, and what a variable, a table or a memo in the module holds.
   * Anything else that holds strings is listed: the build can't tell which classes it makes.
   */
  #value(node: Node | undefined, seen = new Set<Node>()): void {
    if (node === undefined || seen.has(node)) return
    seen.add(node)
    switch (node.type) {
      case 'Literal':
        if (isString(node)) this.#string(node, false, false)
        break
      case 'TemplateLiteral':
        this.#template(node, seen)
        break
      case 'ConditionalExpression':
        this.#value(node.consequent as Node, seen)
        this.#value(node.alternate as Node, seen)
        break
      case 'LogicalExpression':
        this.#value(node.left as Node, seen)
        this.#value(node.right as Node, seen)
        break
      case 'BinaryExpression':
        if (node.operator === '+') this.#pieces(flatten(node), node, seen)
        break
      case 'ArrayExpression':
        for (const element of node.elements as (Node | null)[]) if (element !== null) this.#value(element, seen)
        break
      case 'ObjectExpression':
        this.#keys(node)
        break
      case 'CallExpression':
        this.#callValue(node, seen)
        break
      case 'SequenceExpression':
        this.#value((node.expressions as Node[]).at(-1), seen)
        break
      case 'AssignmentExpression':
        this.#value(node.right as Node, seen)
        break
      case 'ParenthesizedExpression':
      case 'ChainExpression':
        this.#value(node.expression as Node, seen)
        break
      case 'Identifier':
        // Solid computes a class into a variable first: `var _v$ = cond ? "a" : "b"; _$className(el, _v$)`.
        this.#value(this.#declaration(node.name as string, node), seen)
        break
      case 'MemberExpression':
        this.#lookup(node, seen)
        break
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'FunctionDeclaration':
        // A className callback (`({ isActive }) => …`), or a helper the class value calls.
        this.#returns(node, seen)
        break
      default:
        this.#unfollowed(node)
    }
  }

  /** A call in a class value: a class helper, a list joined by hand, a memo, a ref, or a function in the module. */
  #callValue(node: Node, seen: Set<Node>): void {
    const callee = node.callee as Node
    const args = (node.arguments as Node[]).filter(isNode)
    const name = this.#calleeName(callee)
    if (name !== undefined && CLASS_HELPERS.has(name)) {
      for (const arg of args) this.#value(arg, seen)
    } else if (name !== undefined && PASS_THROUGH.has(name) && callee.type === 'MemberExpression') {
      this.#value(callee.object as Node, seen)
      if (name === 'concat') for (const arg of args) this.#value(arg, seen)
    } else if (name !== undefined && MEMOS.has(name) && args[0] !== undefined && isFunction(args[0])) {
      this.#returns(args[0], seen)
    } else if (name !== undefined && (REFS.has(name) || ((name === 'get' || name === 'state') && this.#isSvelte(callee)))) {
      this.#value(args[0], seen)
    } else {
      const target = callee.type === 'Identifier' ? this.#declaration(callee.name as string, callee) : undefined
      const callable = target !== undefined && (isFunction(target) || (target.type === 'CallExpression' && MEMOS.has(this.#calleeName(target.callee as Node) ?? '')))
      if (callable) this.#value(target, seen)
      else this.#unfollowed(node)
    }
  }

  /** `sizes[size]`, `variants.primary`, `cls.value`: a table in the module, or a memo's or a ref's value. */
  #lookup(node: Node, seen: Set<Node>): void {
    const object = node.object as Node
    const table = object.type === 'Identifier' ? this.#declaration(object.name as string, object) : object
    if (table === undefined) return // A prop, a parameter, an import (CSS modules' `styles.button`): written elsewhere.
    const property = node.property as Node
    const key = node.computed === true ? (isString(property) ? property.value : undefined) : nameOf(property)
    if (table.type === 'ObjectExpression') {
      for (const entry of table.properties as Node[]) {
        if (entry.type === 'Property' && (key === undefined || nameOf(entry.key) === key)) this.#value(entry.value as Node, seen)
      }
    } else if (table.type === 'ArrayExpression' && node.computed === true) {
      for (const element of table.elements as (Node | null)[]) if (element !== null) this.#value(element, seen)
    } else if (table.type === 'CallExpression' && key === 'value') {
      this.#value(table, seen)
    }
  }

  /** A class value the build can't follow: if it holds strings, they may be classes it can't rename, so it's listed. */
  #unfollowed(node: Node): void {
    const strings: Node[] = []
    visitAll(node, (child) => {
      if (isString(child) && child.value.trim() !== '') strings.push(child)
      else if (child.type === 'TemplateElement' && (child.value as { raw: string }).raw.trim() !== '') strings.push(child)
    })
    if (strings.length === 0) return
    for (const string of strings) this.#listed.add(string.start)
    this.#warn(node, "makes classes the build can't follow")
  }

  /** What `const name = …` or `function name() {}` declares, in the nearest function (or the module) that declares it. */
  #declaration(name: string, at: Node): Node | undefined {
    for (let scope = this.#parents.get(at); scope !== undefined; scope = this.#parents.get(scope)) {
      if (isFunction(scope) && (scope.params as Node[]).some((param) => bindings(param).includes(name))) return undefined
      if (!isFunction(scope) && scope.type !== 'Program') continue
      const found = findDeclarator(scope, name)
      if (found !== undefined) return found
    }
    return undefined
  }

  /** The values a function returns: Solid's `get class() { return … }`, a className callback, a helper. */
  #returns(fn: Node, seen = new Set<Node>()): void {
    const body = fn.body as Node | undefined
    if (body === undefined) return
    if (body.type !== 'BlockStatement') {
      this.#value(body, seen)
      return
    }
    visitOwn(body, (node) => {
      if (node.type === 'ReturnStatement' && isNode(node.argument)) this.#value(node.argument, seen)
    })
  }

  /** The keys of `{ active: on, "md:flex": wide }`: class names, with the values deciding whether they apply. */
  #keys(object: Node): void {
    for (const property of object.properties as Node[]) {
      if (property.type !== 'Property' || property.computed === true || this.#done.has(property.start)) continue
      const key = property.key as Node
      const name = nameOf(key)
      if (name === undefined) continue
      this.#done.add(property.start)
      const marked = quote(this.#markList(name), isString(key) ? this.code[key.start] : '"')
      if (property.shorthand === true) this.#edit(property.start, property.end, `${marked}: ${this.code.slice(key.start, key.end)}`)
      else this.#edit(key.start, key.end, marked)
    }
  }

  /** Angular's attribute arrays: after the `1` marker, the strings up to the next marker are class names. */
  #angularAttributes(value: Node, flat: boolean): void {
    const lists: Node[] = []
    if (flat && value.type === 'ArrayExpression') lists.push(value)
    else if (value.type === 'ArrayExpression') lists.push(...(value.elements as Node[]).filter((element) => element?.type === 'ArrayExpression'))
    else if (isFunction(value)) {
      visitOwn(value, (node) => {
        if (node.type === 'ReturnStatement' && (node.argument as Node | null)?.type === 'ArrayExpression') {
          lists.push(...((node.argument as Node).elements as Node[]).filter((element) => element?.type === 'ArrayExpression'))
        }
      })
    }
    for (const list of lists) {
      let classes = false
      for (const element of list.elements as (Node | null)[]) {
        if (element === null) continue
        if (element.type === 'Literal' && typeof element.value === 'number') classes = element.value === 1
        else if (classes && isString(element)) this.#string(element, false, false)
      }
    }
  }

  /** A string literal holding a class list; `openStart`/`openEnd` say a piece touches it on that side. */
  #string(node: Node & { value: string }, openStart: boolean, openEnd: boolean): void {
    if (this.#done.has(node.start)) return
    this.#done.add(node.start)
    const marked = this.#markList(node.value, openStart, openEnd)
    if (marked !== node.value) this.#edit(node.start, node.end, quote(marked, this.code[node.start]))
  }

  /**
   * A template literal: the whole names in its text are marked, and the values standing alone between spaces
   * (`` `card ${on ? 'active' : ''}` ``) are class values too; a name touching `${}` is a piece, and is listed.
   */
  #template(node: Node, seen = new Set<Node>()): void {
    if (this.#done.has(node.start)) return
    this.#done.add(node.start)
    const quasis = node.quasis as Node[]
    const raws = quasis.map((quasi) => (quasi.value as { raw: string }).raw)
    let partial = false
    raws.forEach((raw, i) => {
      const openStart = i > 0 && /^\S/.test(raw)
      const openEnd = i < raws.length - 1 && /\S$/.test(raw)
      if ((openStart || openEnd) && raw.trim() !== '') partial = true
      const marked = this.#markList(raw, openStart, openEnd)
      if (marked !== raw) this.#edit(quasis[i]!.start, quasis[i]!.end, marked)
    })
    ;(node.expressions as Node[]).forEach((expression, i) => {
      const before = raws[i] === '' ? i === 0 : /\s$/.test(raws[i]!)
      const after = raws[i + 1] === '' ? i + 1 === raws.length - 1 : /^\s/.test(raws[i + 1]!)
      if (before && after) this.#value(expression, seen)
    })
    if (partial) this.#warn(node, 'builds a class name from pieces')
  }

  /** Strings joined with other values (`"btn-" + variant`, Angular's interpolations): the same rule as a template. */
  #pieces(parts: Node[], whole: Node, seen = new Set<Node>()): void {
    let partial = false
    parts.forEach((part, i) => {
      if (!isString(part)) {
        const before = i === 0 || (isString(parts[i - 1]) && /\s$/.test((parts[i - 1] as Node & { value: string }).value))
        const after = i === parts.length - 1 || (isString(parts[i + 1]) && /^\s/.test((parts[i + 1] as Node & { value: string }).value))
        if (before && after) this.#value(part, seen)
        return
      }
      const openStart = i > 0 && !isString(parts[i - 1]) && /^\S/.test(part.value)
      const openEnd = i < parts.length - 1 && !isString(parts[i + 1]) && /\S$/.test(part.value)
      if (openStart || openEnd) partial = true
      this.#string(part, openStart, openEnd)
    })
    if (partial) this.#warn(whole, 'builds a class name from pieces')
  }

  /** A selector string: `.step[data-done]`, `#a .md\:flex`. */
  #selector(node: Node | undefined): void {
    if (node === undefined || this.#done.has(node.start)) return
    if (isString(node)) {
      const marked = replaceSelectorClasses(node.value, (name) => this.#mark(name))
      this.#done.add(node.start)
      if (marked !== node.value) this.#edit(node.start, node.end, quote(marked, this.code[node.start]))
    } else if (node.type === 'TemplateLiteral') {
      this.#done.add(node.start)
      for (const quasi of node.quasis as Node[]) {
        const raw = (quasi.value as { raw: string }).raw
        const marked = replaceSelectorClasses(raw, (name) => this.#mark(name))
        if (marked !== raw) this.#edit(quasi.start, quasi.end, marked)
      }
    }
  }

  /** `class="…"` attributes inside a string: compiled templates (Svelte, Solid, Vue's static HTML). */
  #htmlString(node: Node & { value: string }): void {
    if (this.#done.has(node.start) || !/class/i.test(node.value)) return
    const marked = replaceHtmlClasses(node.value, (token) => this.#mark(token))
    if (marked === node.value) return
    this.#done.add(node.start)
    this.#edit(node.start, node.end, quote(marked, this.code[node.start]))
  }

  #htmlTemplate(node: Node): void {
    if (this.#done.has(node.start)) return
    for (const quasi of node.quasis as Node[]) {
      const raw = (quasi.value as { raw: string }).raw
      if (!raw.includes('<') || !/class/i.test(raw)) continue
      const marked = replaceHtmlClasses(raw, (token) => this.#mark(token))
      if (marked !== raw) this.#edit(quasi.start, quasi.end, marked)
    }
  }

  /** Marks each whole name in a class list, keeping the whitespace and the pieces at open edges. */
  #markList(list: string, openStart = false, openEnd = false): string {
    return list.replace(/\S+/g, (token, offset: number) => {
      if (openStart && offset === 0) return token
      if (openEnd && offset + token.length === list.length) return token
      return this.#mark(token)
    })
  }

  #mark(name: string): string {
    return `@${this.options.nonce}{${name}}${this.options.nonce}@`
  }

  #edit(start: number, end: number, text: string): void {
    this.#edits.push({ start, end, text })
  }

  #warn(node: Node, reason: string): void {
    this.#warnings.push(`${this.#where(node)} ${reason}`)
  }

  /** `file:line: source`, the source on one line and cut at 80 characters. */
  #where(node: Node): string {
    const line = this.code.slice(0, node.start).split('\n').length
    const source = this.code.slice(node.start, node.end).replace(/\s+/g, ' ')
    return `${this.options.file}:${line}: ${source.length > 80 ? `${source.slice(0, 77)}...` : source}`
  }
}

/**
 * The names in a string that reads like a class list: two names or more, or one with a `-`, `:`, `[` or `/` in it
 * (`text-sm`, `md:flex`; a lone word is too often just a word). Whether they're classes, the CSS decides.
 */
function suspectClasses(value: string): string[] | undefined {
  if (value.length > 400) return undefined
  const names = value.split(/\s+/).filter(Boolean)
  if (names.length === 0 || (names.length === 1 && !/[-:[/]/.test(names[0]!))) return undefined
  return names
}

/** A module the marker doesn't parse (it mentions no class) may still hold a table of classes: its quoted strings. */
function quotedSuspects(code: string, file: string): Suspect[] {
  const suspects: Suspect[] = []
  for (const match of code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const classes = suspectClasses(unescapeJs(match[2]!))
    if (classes === undefined || match[2]!.includes('${')) continue
    const line = code.slice(0, match.index).split('\n').length
    suspects.push({ classes, warning: `${file}:${line}: ${match[0]} reads like class names, outside any class value` })
  }
  return suspects
}

/** The names a parameter binds: `on`, `{ className }`, `[a, b = 1]`, `...rest`. */
function bindings(pattern: Node): string[] {
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name as string]
    case 'ObjectPattern':
      return (pattern.properties as Node[]).flatMap((property) => bindings((property.type === 'RestElement' ? property.argument : property.value) as Node))
    case 'ArrayPattern':
      return (pattern.elements as (Node | null)[]).flatMap((element) => (element === null ? [] : bindings(element)))
    case 'AssignmentPattern':
      return bindings(pattern.left as Node)
    case 'RestElement':
      return bindings(pattern.argument as Node)
    default:
      return []
  }
}

/** A string literal for `value`, in the quotes the code used (`'` or `"`). */
function quote(value: string, quoteChar: string | undefined): string {
  if (quoteChar !== "'") return JSON.stringify(value)
  return `'${JSON.stringify(value).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`
}

/** `"a" + b + "c"` → ["a", b, "c"]. */
function flatten(node: Node): Node[] {
  if (node.type === 'BinaryExpression' && node.operator === '+') return [...flatten(node.left as Node), ...flatten(node.right as Node)]
  return [node]
}

/** Calls `visit` on every node under `root`; a nested function is visited, but not entered. */
function visitOwn(root: Node, visit: (node: Node) => void): void {
  const walk = (node: Node, top: boolean) => {
    visit(node)
    if (!top && isFunction(node)) return
    for (const [key, value] of Object.entries(node)) {
      if (key === 'type' || key === 'start' || key === 'end') continue
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) walk(child, false)
      } else if (isNode(value)) walk(value, false)
    }
  }
  walk(root, true)
}

/** Calls `visit` on every node under `root`, nested functions included. */
function visitAll(root: Node, visit: (node: Node) => void): void {
  visit(root)
  for (const [key, value] of Object.entries(root)) {
    if (key === 'type' || key === 'start' || key === 'end') continue
    for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) visitAll(child, visit)
  }
}

/** What `const name = …` holds, or the function `function name() {}` declares, in a scope (not its nested functions). */
function findDeclarator(scope: Node, name: string): Node | undefined {
  let found: Node | undefined
  visitOwn(scope, (node) => {
    if (found !== undefined || node === scope) return
    if (node.type === 'VariableDeclarator' && nameOf(node.id) === name && isNode(node.init)) found = node.init
    else if (node.type === 'FunctionDeclaration' && nameOf(node.id) === name) found = node
  })
  return found
}

/** A JavaScript string's escapes, undone: `\'` → `'`, `\x41` → `A`, `\u{1F600}` → 😀. */
function unescapeJs(raw: string): string {
  if (!raw.includes('\\')) return raw
  return raw.replace(/\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[\s\S])/g, (_, escape: string) => {
    if (escape[0] === 'x') return String.fromCharCode(Number.parseInt(escape.slice(1), 16))
    if (escape.startsWith('u{')) return String.fromCodePoint(Number.parseInt(escape.slice(2, -1), 16))
    if (escape[0] === 'u' && escape.length === 5) return String.fromCharCode(Number.parseInt(escape.slice(1), 16))
    return ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[escape] ?? escape
  })
}
