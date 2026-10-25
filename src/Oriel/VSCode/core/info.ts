// What `oriel ide:info` prints (schema 1), as the framework defines it in src/Oriel/Framework/ide/types.ts. The
// extension keeps its own copy: it reads apps on any framework version, and imports nothing from the framework.

export interface IdeArgument {
  name: string
  description: string
  required: boolean
  variadic: boolean
  default: string | string[] | undefined
}

export interface IdeOption {
  name: string
  shortcut: string | undefined
  description: string
  mode: 'flag' | 'value' | 'array'
  default: string | string[] | boolean | undefined
}

export interface IdeCommand {
  name: string
  description: string
  arguments: IdeArgument[]
  options: IdeOption[]
}

/** A row of `oriel route:list --json`. */
export interface IdeRoute {
  /** 'GET|HEAD' */
  method: string
  uri: string
  name: string | null
  /** 'PostController@show' or 'Closure' */
  action: string
  middleware: string[]
}

export interface IdeConfigEntry {
  key: string
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object' | 'function'
  /** Left out for anything but a string, number, boolean or null, and for keys that look secret. */
  value?: string | number | boolean | null
  file: string | null
}

export interface IdeEnvEntry {
  name: string
  inEnv: boolean
  inExample: boolean
  /** .env.example's value; .env's is never given. */
  example: string | null
}

/** Every `file` is relative to `oriel.basePath`, with `/` separators. */
export interface IdeInfo {
  schema: 1
  oriel: { version: string; runtime: 'node' | 'bun'; runtimeVersion: string; environment: string; basePath: string }
  commands: IdeCommand[]
  routes: IdeRoute[]
  config: IdeConfigEntry[]
  env: IdeEnvEntry[]
  views: Array<{ name: string; file: string }>
  live: Array<{ name: string; file: string; actions: string[]; properties: string[] }>
  rules: string[]
  inertia: { pages: Array<{ name: string; file: string }> } | null
}

/** Why `ide:info`'s output couldn't be read, in a few words for the status bar and the output channel. */
export class IdeInfoError extends Error {
  override readonly name = 'IdeInfoError'
}

/**
 * The document in `oriel ide:info`'s output: the last line that is a JSON object with a `schema`. Anything printed
 * before it (a package manager's warning, the app's own logging) is skipped.
 */
export function parseIdeInfo(stdout: string): IdeInfo {
  const lines = stdout.split(/\r?\n/).reverse()
  for (const line of lines) {
    const text = line.trim()
    if (!text.startsWith('{')) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      continue
    }
    if (typeof parsed !== 'object' || parsed === null || !('schema' in parsed)) continue
    if (parsed.schema !== 1) throw new IdeInfoError(`unsupported schema ${String(parsed.schema)}`)
    return parsed as IdeInfo
  }
  throw new IdeInfoError('no ide:info document in the output')
}

/** The first framework version with `oriel ide:info`. */
const FIRST = '0.1.0-alpha.9'

/** Whether an app on `version` of @orieljs/framework has `oriel ide:info`. */
export function supportsIdeInfo(version: string): boolean {
  const comparison = compareVersions(version, FIRST)
  return comparison !== undefined && comparison >= 0
}

type Parsed = { core: [number, number, number]; pre: string[] }

function parseVersion(version: string): Parsed | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim())
  if (!match) return undefined
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split('.') : [] }
}

/** Semantic versioning's order: a pre-release comes before its release, identifiers compare numerically or by text. */
function compareVersions(a: string, b: string): number | undefined {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return undefined
  for (let i = 0; i < 3; i++) if (left.core[i] !== right.core[i]) return left.core[i]! - right.core[i]!
  if (left.pre.length === 0 || right.pre.length === 0) return right.pre.length - left.pre.length
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i++) {
    const x = left.pre[i]
    const y = right.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const numeric = /^\d+$/
    if (numeric.test(x) && numeric.test(y)) return Number(x) - Number(y)
    if (numeric.test(x)) return -1
    if (numeric.test(y)) return 1
    return x < y ? -1 : 1
  }
  return 0
}
