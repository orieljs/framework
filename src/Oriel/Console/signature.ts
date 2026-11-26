import type { OptionValue } from '@orieljs/contracts'
import { InvalidSignatureError } from './errors'

export interface ArgumentDefinition {
  readonly name: string
  readonly description: string
  readonly required: boolean
  readonly variadic: boolean
  readonly default: string | string[] | undefined
}

export interface OptionDefinition {
  readonly name: string
  readonly shortcut: string | undefined
  readonly description: string
  readonly mode: 'flag' | 'value' | 'array'
  readonly default: string | string[] | boolean | undefined
}

export interface ParsedSignature {
  readonly name: string
  readonly arguments: ArgumentDefinition[]
  readonly options: OptionDefinition[]
}

export interface ParsedInput {
  arguments: Record<string, string | string[]>
  options: Record<string, string | string[] | true>
}

const PARAMETER = /\{(.+?)\}/g
const ARGUMENT_SHAPE = /^([A-Za-z][A-Za-z0-9_-]*)(\?)?(\*)?(?:=(.*))?$/
const OPTION_SHAPE = /^(?:([A-Za-z])\|)?([A-Za-z][A-Za-z0-9_-]*)(=)?(.*)?$/

function splitDescription(body: string): [string, string] {
  const index = body.indexOf(' : ')
  return index === -1 ? [body.trim(), ''] : [body.slice(0, index).trim(), body.slice(index + 3).trim()]
}

function parseArgument(body: string): ArgumentDefinition {
  const [spec, description] = splitDescription(body)
  const match = ARGUMENT_SHAPE.exec(spec)
  if (!match) throw new InvalidSignatureError(`Invalid argument definition: {${body}}`)
  const [, name, optional, variadic, rawDefault] = match
  const isVariadic = variadic === '*'
  const hasDefault = rawDefault !== undefined
  return {
    name: name!,
    description,
    required: isVariadic ? !optional : !optional && !hasDefault,
    variadic: isVariadic,
    default: hasDefault ? (isVariadic ? (rawDefault === '' ? [] : rawDefault!.split(',')) : rawDefault) : undefined,
  }
}

function parseOption(body: string): OptionDefinition {
  const [spec, description] = splitDescription(body)
  const match = OPTION_SHAPE.exec(spec)
  if (!match) throw new InvalidSignatureError(`Invalid option definition: {--${body}}`)
  const [, shortcut, name, equals, rawDefault] = match
  if (!equals) return { name: name!, shortcut, description, mode: 'flag', default: false }
  if (rawDefault === '*') return { name: name!, shortcut, description, mode: 'array', default: [] }
  return { name: name!, shortcut, description, mode: 'value', default: rawDefault === '' ? undefined : rawDefault! }
}

/** Parses a Laravel-style signature: `'mail:send {user} {--queue=default}'`. */
export function parseSignature(signature: string): ParsedSignature {
  const name = signature.trim().split(/\s+/)[0] ?? ''
  if (name === '') throw new InvalidSignatureError('A command signature needs a name.')
  const args: ArgumentDefinition[] = []
  const options: OptionDefinition[] = []
  for (const match of signature.matchAll(PARAMETER)) {
    const body = match[1]!.trim()
    if (body.startsWith('--')) options.push(parseOption(body.slice(2)))
    else args.push(parseArgument(body))
  }
  return { name, arguments: args, options }
}

/**
 * Records one option. A value/array option with no inline value takes the next token (`--queue high`), unless that
 * token is missing or starts with `-`; then nothing is recorded and the declared default applies (Symfony's
 * VALUE_OPTIONAL). Returns how many extra argv tokens it consumed.
 */
function applyOption(
  options: ParsedInput['options'],
  def: OptionDefinition,
  inline: string | undefined,
  next: string | undefined,
): number {
  if (def.mode === 'flag') {
    options[def.name] = true
    return 0
  }
  const takesNext = inline === undefined && next !== undefined && !next.startsWith('-')
  const value = takesNext ? next : inline
  if (value === undefined) return 0
  if (def.mode === 'array') {
    const existing = options[def.name]
    options[def.name] = Array.isArray(existing) ? [...existing, value] : [value]
  } else {
    options[def.name] = value
  }
  return takesNext ? 1 : 0
}

/**
 * Handles a single `-x...` token. Symfony-style shortcut expansion: each character is looked up as a shortcut in
 * turn. A flag shortcut just sets its flag and moves to the next character (`-mfc` -> `-m -f -c`). A value/array
 * shortcut consumes the *rest* of the token as its inline value (or, if nothing is left, the next argv token, same
 * as a lone `-Q high`) and ends the token — nothing follows a value. An unknown character throws the same error a
 * standalone unknown shortcut throws.
 */
function applyShortcutToken(
  options: ParsedInput['options'],
  token: string,
  next: string | undefined,
  shortcuts: Map<string, string>,
  byName: Map<string, OptionDefinition>,
): number {
  let pos = 1
  while (pos < token.length) {
    const shortcutChar = token[pos]!
    const name = shortcuts.get(shortcutChar)
    if (!name) throw new InvalidSignatureError(`The "-${shortcutChar}" option does not exist.`)
    const def = byName.get(name)!
    if (def.mode === 'flag') {
      options[def.name] = true
      pos++
      continue
    }
    const rest = token.slice(pos + 1)
    const inline = rest === '' ? undefined : rest.replace(/^=/, '')
    return applyOption(options, def, inline, next)
  }
  return 0
}

/**
 * Parses argv (without the command name) against a signature already produced by parseSignature(). With
 * `unknownAsArguments` (Laravel's ignoreValidationErrors()), an option the signature doesn't declare is kept as a
 * positional in its place instead of failing, so a command can pass it on (`oriel test --coverage`).
 */
export function parseArgv(argv: string[], signature: ParsedSignature, parse: { unknownAsArguments?: boolean } = {}): ParsedInput {
  const shortcuts = new Map(signature.options.filter((o) => o.shortcut).map((o) => [o.shortcut!, o.name]))
  const byName = new Map(signature.options.map((o) => [o.name, o]))
  const options: ParsedInput['options'] = {}
  const positionals: string[] = []

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=')
      const name = eq === -1 ? token.slice(2) : token.slice(2, eq)
      const inline = eq === -1 ? undefined : token.slice(eq + 1)
      const def = byName.get(name)
      if (!def && parse.unknownAsArguments) {
        positionals.push(token)
        continue
      }
      if (!def) throw new InvalidSignatureError(`The "--${name}" option does not exist.`)
      i += applyOption(options, def, inline, argv[i + 1])
    } else if (token.length > 1 && token.startsWith('-') && parse.unknownAsArguments && !shortcuts.has(token[1]!)) {
      positionals.push(token)
    } else if (token.length > 1 && token.startsWith('-')) {
      i += applyShortcutToken(options, token, argv[i + 1], shortcuts, byName)
    } else {
      positionals.push(token)
    }
  }

  const args: ParsedInput['arguments'] = {}
  let cursor = 0
  for (const arg of signature.arguments) {
    if (arg.variadic) {
      args[arg.name] = positionals.slice(cursor)
      cursor = positionals.length
    } else if (cursor < positionals.length) {
      args[arg.name] = positionals[cursor]!
      cursor++
    }
  }
  if (cursor < positionals.length) {
    const expected = signature.arguments.map((arg) => `"${arg.name}"`).join(' ')
    throw new InvalidSignatureError(
      expected === ''
        ? `No arguments expected, got "${positionals[cursor]}".`
        : `Too many arguments, expected arguments ${expected}.`,
    )
  }
  return { arguments: args, options }
}

/** Throws InvalidSignatureError naming the first missing required argument. */
export function validateRequiredArguments(signature: ParsedSignature, input: ParsedInput): void {
  for (const arg of signature.arguments) {
    const value = input.arguments[arg.name]
    const missing = arg.variadic ? !Array.isArray(value) || value.length === 0 : value === undefined
    if (arg.required && missing) throw new InvalidSignatureError(`Not enough arguments (missing: "${arg.name}").`)
  }
}

/** Applies declared defaults (including [] for a missing variadic) to whatever parseArgv found. */
export function resolveArguments(signature: ParsedSignature, input: ParsedInput): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = { ...input.arguments }
  for (const arg of signature.arguments) {
    if (arg.name in result) continue
    if (arg.default !== undefined) result[arg.name] = arg.default
    else if (arg.variadic) result[arg.name] = []
  }
  return result
}

/** Every declared option, resolved to what was passed or its declared default (flag: false, value: undefined unless a default was set, array: []). */
export function resolveOptions(signature: ParsedSignature, input: ParsedInput): Record<string, OptionValue> {
  const result: Record<string, OptionValue> = {}
  for (const opt of signature.options) {
    result[opt.name] = opt.name in input.options ? input.options[opt.name]! : opt.default
  }
  return result
}
