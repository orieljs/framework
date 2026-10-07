import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { parseCliArgs, UsageError } from '../../src/Oriel/CreateApp/args'
import { CANCELLED, choose, clackPrompter, isInteractive, type Prompter } from '../../src/Oriel/CreateApp/prompts'

// Scripted answers, in order (undefined takes the prompt's default); every question is recorded.
const asked: string[] = []
let answers: unknown[] = []
const CANCEL = Symbol('cancel')
const answer = (kind: string) => async (options: { message: string; defaultValue?: string; initialValue?: unknown; options?: { value: string }[] }) => {
  asked.push(`${kind}: ${options.message}${options.options ? ` [${options.options.map((o) => o.value).join(', ')}]` : ''}`)
  const next = answers.shift()
  return (next === undefined ? (options.defaultValue ?? options.initialValue) : next) as never
}
const prompter: Prompter = { text: answer('text'), select: answer('select'), confirm: answer('confirm'), isCancel: (value): value is symbol => value === CANCEL }

const cwd = mkdtempSync(join(tmpdir(), 'oriel-prompts-'))
afterAll(() => rmSync(cwd, { recursive: true, force: true }))
beforeEach(() => {
  asked.length = 0
  answers = []
})

const interactive = { cwd, interactive: true, detected: 'pnpm' as const, prompter }
const scripted = { cwd, interactive: false, detected: 'pnpm' as const, prompter }

test("the real prompter is clack's", () => {
  expect(Object.keys(clackPrompter)).toEqual(['text', 'select', 'confirm', 'isCancel'])
})

describe('isInteractive', () => {
  const tty = { isTTY: true }
  test('only with TTYs on both ends, no --yes and no CI', () => {
    expect(isInteractive({ yes: false }, {}, tty, tty)).toBe(true)
    expect(isInteractive({ yes: false }, {}, { isTTY: false }, tty)).toBe(false)
    expect(isInteractive({ yes: false }, {}, {}, tty)).toBe(false)
    expect(isInteractive({ yes: false }, {}, tty, {})).toBe(false)
    expect(isInteractive({ yes: true }, {}, tty, tty)).toBe(false)
    expect(isInteractive({ yes: false }, { CI: 'true' }, tty, tty)).toBe(false)
    expect(isInteractive({ yes: false }, { CI: '1' }, tty, tty)).toBe(false)
    expect(isInteractive({ yes: false }, { CI: 'false' }, tty, tty)).toBe(true)
    expect(isInteractive({ yes: false }, { CI: '' }, tty, tty)).toBe(true)
  })
})

describe('in a terminal', () => {
  test('asks name, stack, framework, install, git in that order, with the defaults', async () => {
    answers = ['blog', 'inertia', 'vue']
    const choices = await choose(parseCliArgs([]), interactive)
    expect(asked).toEqual([
      'text: What is your app called?',
      'select: Which stack? [inertia, live, api]',
      'select: Which framework? [react, vue, svelte, solid, angular]',
      'confirm: Install dependencies with pnpm?',
      'confirm: Initialize a git repository?',
    ])
    expect(choices).toEqual({ dir: join(cwd, 'blog'), name: 'blog', kit: 'vue', pm: 'pnpm', install: true, git: true, overwrite: false })
  })

  test('flags skip their prompts; Live and API ask no framework', async () => {
    answers = ['live', false, false]
    expect(await choose(parseCliArgs(['site']), interactive)).toMatchObject({ name: 'site', kit: 'live', install: false, git: false })
    expect(asked).toEqual(['select: Which stack? [inertia, live, api]', 'confirm: Install dependencies with pnpm?', 'confirm: Initialize a git repository?'])
    asked.length = 0
    expect(await choose(parseCliArgs(['site', '--api', '--no-install', '--git', '--pm=bun']), interactive)).toMatchObject({ kit: 'api', pm: 'bun', install: false, git: true })
    expect(asked).toEqual([])
  })

  test('the default name is oriel-app', async () => {
    answers = [undefined, 'api']
    expect(await choose(parseCliArgs([]), interactive)).toMatchObject({ name: 'oriel-app', dir: join(cwd, 'oriel-app') })
  })

  test('a non-empty target is confirmed (no by default); --force replaces it without asking', async () => {
    mkdirSync(join(cwd, 'full'), { recursive: true })
    writeFileSync(join(cwd, 'full/file.txt'), 'x')
    expect(await choose(parseCliArgs(['full', '--api']), interactive)).toBe(CANCELLED)
    expect(asked).toEqual(['confirm: full is not empty. Remove its files and continue?'])
    answers = [true]
    expect(await choose(parseCliArgs(['full', '--api']), interactive)).toMatchObject({ overwrite: true })
    asked.length = 0
    expect(await choose(parseCliArgs(['full', '--api', '--force', '-y']), scripted)).toMatchObject({ overwrite: true })
    expect(asked).toEqual([])
  })

  test('Ctrl-C at any prompt cancels', async () => {
    for (const at of [0, 1, 2, 3, 4]) {
      answers = ['blog', 'inertia', 'react', true, true]
      answers[at] = CANCEL
      expect(await choose(parseCliArgs([]), interactive), `prompt ${at}`).toBe(CANCELLED)
    }
  })
})

describe('outside a terminal', () => {
  test('nothing is asked: flags, then the defaults (install and git yes, the detected package manager)', async () => {
    expect(await choose(parseCliArgs(['blog', '--inertia=solid']), scripted)).toEqual({
      dir: join(cwd, 'blog'), name: 'blog', kit: 'solid', pm: 'pnpm', install: true, git: true, overwrite: false,
    })
    expect(await choose(parseCliArgs(['--live']), { cwd, interactive: false })).toMatchObject({ name: 'oriel-app', pm: 'npm' })
    expect(asked).toEqual([])
  })

  test('no stack is an error, unless --yes (React)', async () => {
    await expect(choose(parseCliArgs(['blog']), scripted)).rejects.toThrow(UsageError)
    await expect(choose(parseCliArgs(['blog']), scripted)).rejects.toThrow('No stack chosen: pass --inertia[=<framework>], --live or --api (or --yes for React).')
    expect(await choose(parseCliArgs(['blog', '--yes']), scripted)).toMatchObject({ kit: 'react' })
    expect(asked).toEqual([])
  })

  test('a non-empty target needs --force', async () => {
    mkdirSync(join(cwd, 'taken'), { recursive: true })
    writeFileSync(join(cwd, 'taken/file.txt'), 'x')
    await expect(choose(parseCliArgs(['taken', '--api']), scripted)).rejects.toThrow('taken is not empty: use --force to replace its files.')
  })

  test('an invalid name is an error with a suggestion, in a terminal too', async () => {
    await expect(choose(parseCliArgs(['My App', '--api']), scripted)).rejects.toThrow('"My App" can\'t be the app\'s name: npm names are lowercase. Try "my-app".')
    await expect(choose(parseCliArgs(['http', '--api']), interactive)).rejects.toThrow('"http" is a reserved name')
  })
})
