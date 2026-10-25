import type { IdeArgument, IdeInfo, IdeOption } from './info'

/** A `make:*` command as **OrielJS: Make…** offers it. */
export interface Generator {
  name: string
  description: string
  arguments: IdeArgument[]
  options: IdeOption[]
}

/** The app's `make:*` commands, by name, each with the arguments and options of its own signature. */
export function makeGenerators(info: IdeInfo): Generator[] {
  return info.commands
    .filter((command) => command.name.startsWith('make:'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, description, arguments: args, options }) => ({ name, description, arguments: args, options }))
}

/**
 * The command line for `oriel <command>`, one array item per argument (for execFile; `shellLine()` makes it a line
 * for the terminal): the arguments in order, then each flag (`-m` for a one-letter shortcut, `--resource`), then each
 * option with its value (`--model=Post`).
 */
export function commandLine(
  runtime: 'node' | 'bun',
  command: string,
  values: { arguments: Record<string, string>; flags: string[]; options: Record<string, string> },
): string[] {
  return [
    runtime,
    'oriel',
    command,
    ...Object.values(values.arguments).filter((value) => value !== ''),
    ...values.flags.map((flag) => (flag.length === 1 ? `-${flag}` : `--${flag}`)),
    ...Object.entries(values.options).map(([name, value]) => `--${name}=${value}`),
  ]
}

/**
 * A command line for the terminal: each item as it is, or in single quotes when the shell would read it otherwise.
 * PowerShell (VS Code's terminal on Windows) escapes a quote by doubling it; sh, bash and zsh close and reopen.
 */
export function shellLine(args: string[], shell: 'posix' | 'powershell' = 'posix'): string {
  return args
    .map((arg) => {
      if (/^[A-Za-z0-9_\-.,:/=@%+]+$/.test(arg)) return arg
      return shell === 'powershell' ? `'${arg.replace(/'/g, "''")}'` : `'${arg.replace(/'/g, "'\\''")}'`
    })
    .join(' ')
}

/**
 * The type generators a changed file calls for (`changed` is relative to the app): routes give `route:types`;
 * controllers (their `inertia()` calls) both, with Inertia; pages `inertia:types`; anything else, nothing. The
 * generated files themselves (resources/js/oriel) change nothing.
 */
export function typesToRun(changed: string, hasInertia: boolean): Array<'route:types' | 'inertia:types'> {
  const path = changed.replace(/\\/g, '/')
  if (path.startsWith('routes/')) return ['route:types']
  if (path.startsWith('app/Http/Controllers/')) return hasInertia ? ['route:types', 'inertia:types'] : ['route:types']
  if (path.startsWith('resources/js/pages/')) return hasInertia ? ['inertia:types'] : []
  return []
}

/**
 * The files a `make:*` command reports (`Model [app/Models/Post.ts] created successfully.`), relative to the app:
 * the command prints some absolute, some relative.
 */
export function createdFiles(output: string, root: string): string[] {
  const base = root.replace(/[\\/]+$/, '')
  return [...output.matchAll(/\[([^\]\r\n]+)\] created successfully\./g)].map(([, path]) => {
    const file = path!.replace(/\\/g, '/')
    const prefix = `${base.replace(/\\/g, '/')}/`
    return file.startsWith(prefix) ? file.slice(prefix.length) : file
  })
}
