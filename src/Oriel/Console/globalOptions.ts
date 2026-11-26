import type { ParsedSignature } from './signature'

/** The options every command takes, as Laravel's (Symfony's) application-wide ones. */
export interface GlobalOptions {
  /** False with `-n`/`--no-interaction`: questions take their defaults. */
  interactive: boolean
  /** -1 with `-q`/`--quiet`, 1–3 with `-v`/`-vv`/`-vvv`, else 0. */
  verbosity: -1 | 0 | 1 | 2 | 3
  /** `--env=<e>`: read by loadEnvironment() before the config loads. */
  env?: string
  /** `-V`/`--version`. */
  version: boolean
}

/** The global options and their help lines, in Laravel's order, for `list`. */
export const GLOBAL_OPTION_HELP: ReadonlyArray<readonly [string, string]> = [
  ['-h, --help', 'Display help for the given command. When no command is given display help for the list command'],
  ['-q, --quiet', 'Do not output any message'],
  ['-V, --version', 'Display this application version'],
  ['    --ansi|--no-ansi', "Accepted for Laravel's scripts; Oriel's output has no colours"],
  ['-n, --no-interaction', 'Do not ask any interactive question'],
  ['    --env[=ENV]', 'The environment the command should run under'],
  ['-v|vv|vvv, --verbose', 'Increase the verbosity of messages: 1 for normal output, 2 for more verbose output and 3 for debug'],
]

const VERBOSE: Record<string, 1 | 2 | 3> = { '-v': 1, '-vv': 2, '-vvv': 3, '--verbose': 1 }

/** Whether a token is the command's own option (its long name or its shortcut), which then stays the command's. */
function declared(token: string, signature: ParsedSignature | undefined): boolean {
  if (signature === undefined) return false
  if (token.startsWith('--')) {
    const name = token.slice(2).split('=')[0]
    return signature.options.some((option) => option.name === name)
  }
  return signature.options.some((option) => option.shortcut !== undefined && `-${option.shortcut}` === token)
}

/**
 * Takes the global options out of argv, before `--` only. An option or shortcut the command declares itself stays the
 * command's, so `deploy --env=production` keeps a declared `--env`.
 */
export function splitGlobalOptions(argv: string[], signature?: ParsedSignature): { argv: string[]; options: GlobalOptions } {
  const options: GlobalOptions = { interactive: true, verbosity: 0, version: false }
  const rest: string[] = []
  let quiet = false
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--') {
      rest.push(...argv.slice(i))
      break
    }
    if (declared(token, signature)) {
      rest.push(token)
      continue
    }
    if (token === '-n' || token === '--no-interaction') options.interactive = false
    else if (token === '-q' || token === '--quiet') quiet = true
    else if (token === '-V' || token === '--version') options.version = true
    else if (token === '--ansi' || token === '--no-ansi') continue
    else if (VERBOSE[token] !== undefined) options.verbosity = Math.max(options.verbosity, VERBOSE[token]!) as GlobalOptions['verbosity']
    else if (/^--verbose=[123]$/.test(token)) options.verbosity = Number(token.slice(-1)) as GlobalOptions['verbosity']
    else if (token.startsWith('--env=')) options.env = token.slice('--env='.length)
    else if (token === '--env' && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('-')) options.env = argv[++i]
    else rest.push(token)
  }
  if (quiet) options.verbosity = -1
  return { argv: rest, options }
}

/** Where the command name is in argv: past the global options before it (`oriel -n migrate`), or -1 when there's none. */
export function commandIndex(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--') return -1
    if (token === '--env' && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('-')) {
      i++
      continue
    }
    if (splitGlobalOptions([token]).argv.length === 0) continue
    return i
  }
  return -1
}

/**
 * The global options among Artisan::call()-style parameters (`'--no-interaction': true`, `'--quiet': true`,
 * `'--verbose': 2`), taken out unless the command declares an option of that name.
 */
export function splitGlobalParameters(
  parameters: Record<string, unknown>,
  signature: ParsedSignature,
): { parameters: Record<string, unknown>; interactive?: boolean; verbosity?: GlobalOptions['verbosity'] } {
  const rest: Record<string, unknown> = {}
  let interactive: boolean | undefined
  let verbosity: GlobalOptions['verbosity'] | undefined
  for (const [key, value] of Object.entries(parameters)) {
    const name = key.replace(/^-+/, '')
    if (key.startsWith('-') && signature.options.some((option) => option.name === name || option.shortcut === name)) {
      rest[key] = value
    } else if ((key === '--no-interaction' || key === '-n') && value) interactive = false
    else if ((key === '--quiet' || key === '-q') && value) verbosity = -1
    else if (key === '--verbose' || key === '-v') {
      if (value) verbosity ??= (typeof value === 'number' && value >= 1 && value <= 3 ? value : 1) as GlobalOptions['verbosity']
    } else if (key === '--ansi' || key === '--no-ansi' || key === '--env') continue
    else rest[key] = value
  }
  return { parameters: rest, ...(interactive !== undefined && { interactive }), ...(verbosity !== undefined && { verbosity }) }
}
