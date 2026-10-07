import { basename, relative, resolve } from 'node:path'
import * as p from '@clack/prompts'
import { INERTIA_FRAMEWORKS, UsageError, type CliOptions, type PackageManagerName } from './args'
import { isEmptyDir } from './create'
import type { Kit } from './kits'
import { invalidName, toValidName } from './name'

/** Everything the app needs, decided by flags, prompts and defaults. */
export interface Choices {
  /** The target directory (absolute). */
  dir: string
  name: string
  kit: Kit
  pm: PackageManagerName
  install: boolean
  git: boolean
  /** The target has files that will be removed (--force or confirmed). */
  overwrite: boolean
}

/** The prompts choose() asks through: clack's, or scripted answers in tests. */
export interface Prompter {
  text(options: { message: string; placeholder?: string; defaultValue?: string; validate?: (value: string | undefined) => string | undefined }): Promise<string | symbol>
  select<T extends string>(options: { message: string; options: { value: T; label: string; hint?: string }[] }): Promise<T | symbol>
  confirm(options: { message: string; initialValue?: boolean }): Promise<boolean | symbol>
  isCancel(value: unknown): value is symbol
}

export const clackPrompter: Prompter = {
  text: (options) => p.text(options),
  select: <T extends string>(options: { message: string; options: { value: T; label: string; hint?: string }[] }) => p.select(options as p.SelectOptions<T>),
  confirm: (options) => p.confirm(options),
  isCancel: p.isCancel,
}

export interface PromptContext {
  cwd: string
  interactive: boolean
  /** The package manager running the installer (npm when unknown). */
  detected?: PackageManagerName
  prompter?: Prompter
}

export const DEFAULT_NAME = 'oriel-app'
export const CANCELLED = Symbol('cancelled')

const FRAMEWORK_LABELS: Record<(typeof INERTIA_FRAMEWORKS)[number], string> = {
  react: 'React',
  vue: 'Vue',
  svelte: 'Svelte',
  solid: 'Solid',
  angular: 'Angular',
}

/**
 * Prompts only in a terminal: stdin and stdout are TTYs, no --yes, and CI isn't set. (Clack exits with code 13 when
 * stdin closes, so a prompt outside a terminal would end the process.)
 */
export function isInteractive(
  options: Pick<CliOptions, 'yes'>,
  env: Readonly<Record<string, string | undefined>>,
  stdin: { isTTY?: boolean },
  stdout: { isTTY?: boolean },
): boolean {
  const ci = env.CI !== undefined && env.CI !== '' && env.CI !== '0' && env.CI !== 'false'
  return !options.yes && stdin.isTTY === true && stdout.isTTY === true && !ci
}

/**
 * Decides the app: flags first; then prompts in this order (name, stack, framework, install, git init) in a terminal,
 * or the defaults outside one. Outside a terminal, a missing stack is an error unless --yes (React).
 */
export async function choose(options: CliOptions, context: PromptContext): Promise<Choices | typeof CANCELLED> {
  const ui = context.prompter ?? clackPrompter
  const pm = options.pm ?? context.detected ?? 'npm'

  let target = options.target
  if (target === undefined && context.interactive) {
    const answer = await ui.text({
      message: 'What is your app called?',
      placeholder: DEFAULT_NAME,
      defaultValue: DEFAULT_NAME,
      validate: (value) => invalidName(basename(resolve(context.cwd, value || DEFAULT_NAME))),
    })
    if (ui.isCancel(answer)) return CANCELLED
    target = answer
  }
  const dir = resolve(context.cwd, target ?? DEFAULT_NAME)
  const name = basename(dir)
  const problem = invalidName(name)
  if (problem) throw new UsageError(`"${name}" can't be the app's name: ${problem}. Try "${toValidName(name)}".`)

  let overwrite = false
  if (!isEmptyDir(dir)) {
    const shown = relative(context.cwd, dir) || 'The current directory'
    if (options.force) overwrite = true
    else if (!context.interactive) throw new UsageError(`${shown} is not empty: use --force to replace its files.`)
    else {
      const answer = await ui.confirm({ message: `${shown} is not empty. Remove its files and continue?`, initialValue: false })
      if (ui.isCancel(answer) || !answer) return CANCELLED
      overwrite = true
    }
  }

  let kit = options.kit
  if (kit === undefined && context.interactive) {
    const stack = await ui.select({
      message: 'Which stack?',
      options: [
        { value: 'inertia', label: 'Inertia', hint: 'React, Vue, Svelte, Solid or Angular pages' },
        { value: 'live', label: 'Live', hint: 'server-driven components' },
        { value: 'api', label: 'API only', hint: 'JSON and personal access tokens' },
      ],
    })
    if (ui.isCancel(stack)) return CANCELLED
    if (stack === 'inertia') {
      const framework = await ui.select({
        message: 'Which framework?',
        options: INERTIA_FRAMEWORKS.map((value) => ({ value, label: FRAMEWORK_LABELS[value], ...(value === 'angular' ? { hint: 'no server-side rendering' } : {}) })),
      })
      if (ui.isCancel(framework)) return CANCELLED
      kit = framework
    } else {
      kit = stack
    }
  }
  if (kit === undefined) {
    if (!options.yes) throw new UsageError('No stack chosen: pass --inertia[=<framework>], --live or --api (or --yes for React).')
    kit = 'react'
  }

  const ask = async (message: string): Promise<boolean | typeof CANCELLED> => {
    const answer = await ui.confirm({ message, initialValue: true })
    return ui.isCancel(answer) ? CANCELLED : answer
  }
  const install = options.install ?? (context.interactive ? await ask(`Install dependencies with ${pm}?`) : true)
  if (install === CANCELLED) return CANCELLED
  const git = options.git ?? (context.interactive ? await ask('Initialize a git repository?') : true)
  if (git === CANCELLED) return CANCELLED

  return { dir, name, kit, pm, install, git, overwrite }
}
