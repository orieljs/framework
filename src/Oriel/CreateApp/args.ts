import { parseArgs } from 'node:util'
import { KITS, type Kit } from './kits'

export const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const
export type PackageManagerName = (typeof PACKAGE_MANAGERS)[number]

/** The Inertia frameworks, in the prompt's order: `--inertia=<framework>` (a bare `--inertia` is React). */
export const INERTIA_FRAMEWORKS = ['react', 'vue', 'svelte', 'solid', 'angular'] as const satisfies readonly Kit[]

/** What the command line asked for. Undefined means "not given": a prompt or a default decides. */
export interface CliOptions {
  /** The target directory (the app's name is its last segment). */
  target?: string
  kit?: Kit
  pm?: PackageManagerName
  install?: boolean
  git?: boolean
  force: boolean
  yes: boolean
  help: boolean
  version: boolean
}

/** A command line that can't run: printed as one line, exit code 1. */
export class UsageError extends Error {
  override name = 'UsageError'
}

export const HELP = `Usage: create-oriel-app [name] [options]

Creates a new Oriel application from a starter kit.

Stacks (pick one; asked when none is given):
  --inertia[=<framework>]  Inertia with react (the default), vue, svelte, solid or angular
  --live                   Live (server-driven components)
  --api                    API only (JSON and personal access tokens)

Options:
  --pm <npm|pnpm|yarn|bun> package manager (default: the one running this command)
  --install, --no-install  install dependencies, set the app key, migrate and build (default: yes)
  --git, --no-git          initialize a git repository (default: yes)
  -f, --force              empty a non-empty target directory without asking
  -y, --yes                use the defaults for everything not given (React, install, git)
  -h, --help               show this help
  -v, --version            show the version

With npm, pass the options after --:  npm create oriel-app@latest blog -- --inertia=vue`

/** Parses the arguments after `create-oriel-app`. Throws UsageError for unknown, invalid or conflicting options. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  // node:util has no optional option values: a bare --inertia means React.
  // A bare --inertia directly followed by a framework name takes it (`--inertia vue`).
  const args = argv.flatMap((arg, i) => {
    if (arg !== '--inertia') return i > 0 && argv[i - 1] === '--inertia' && isFramework(arg) ? [] : [arg]
    const next = argv[i + 1]
    return [next !== undefined && isFramework(next) ? `--inertia=${next}` : '--inertia=react']
  })
  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(args)
  } catch (error) {
    throw new UsageError(String((error as Error).message).split('. ')[0]!.replace(/\.$/, '') + '.')
  }
  const { values, positionals } = parsed
  if (positionals.length > 1) throw new UsageError(`Expected one app name, got ${positionals.length}: ${positionals.join(' ')}.`)

  const stacks: Kit[] = []
  if (values.inertia !== undefined) {
    const framework = values.inertia
    if (!(INERTIA_FRAMEWORKS as readonly string[]).includes(framework)) {
      throw new UsageError(`Unknown Inertia framework "${framework}": use ${INERTIA_FRAMEWORKS.join(', ')}.`)
    }
    stacks.push(framework as Kit)
  }
  if (values.live) stacks.push('live')
  if (values.api) stacks.push('api')
  if (stacks.length > 1) throw new UsageError('Choose one stack: --inertia, --live or --api.')

  if (values.pm !== undefined && !(PACKAGE_MANAGERS as readonly string[]).includes(values.pm)) {
    throw new UsageError(`Unknown package manager "${values.pm}": use ${PACKAGE_MANAGERS.join(', ')}.`)
  }

  return {
    target: positionals[0],
    kit: stacks[0],
    pm: values.pm as PackageManagerName | undefined,
    install: toggle(values.install, values['no-install'], 'install'),
    git: toggle(values.git, values['no-git'], 'git'),
    force: values.force ?? false,
    yes: values.yes ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  }
}

const isFramework = (value: string): boolean => (INERTIA_FRAMEWORKS as readonly string[]).includes(value)

function parse(args: string[]) {
  return parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      inertia: { type: 'string' },
      live: { type: 'boolean' },
      api: { type: 'boolean' },
      pm: { type: 'string' },
      install: { type: 'boolean' },
      'no-install': { type: 'boolean' },
      git: { type: 'boolean' },
      'no-git': { type: 'boolean' },
      force: { type: 'boolean', short: 'f' },
      yes: { type: 'boolean', short: 'y' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
}

function toggle(on: boolean | undefined, off: boolean | undefined, name: string): boolean | undefined {
  if (on && off) throw new UsageError(`Choose --${name} or --no-${name}, not both.`)
  return on ? true : off ? false : undefined
}

/** Kits by name, for the code that only has a string. */
export const isKit = (value: string): value is Kit => Object.hasOwn(KITS, value)
