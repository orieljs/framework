import { describe, expect, test } from 'vitest'
import { HELP, parseCliArgs, UsageError } from '../../src/Oriel/CreateApp/args'
import { invalidName, toValidName } from '../../src/Oriel/CreateApp/name'

describe('parseCliArgs', () => {
  test('nothing given: every choice is left to a prompt or a default', () => {
    expect(parseCliArgs([])).toEqual({ target: undefined, kit: undefined, pm: undefined, install: undefined, git: undefined, force: false, yes: false, help: false, version: false })
  })

  test('the stack flags pick the kit; a bare --inertia is React, wherever it stands', () => {
    expect(parseCliArgs(['blog', '--inertia=vue']).kit).toBe('vue')
    expect(parseCliArgs(['blog', '--inertia']).kit).toBe('react')
    expect(parseCliArgs(['--inertia', 'blog'])).toMatchObject({ kit: 'react', target: 'blog' })
    expect(parseCliArgs(['--inertia', 'vue'])).toMatchObject({ kit: 'vue', target: undefined })
    expect(parseCliArgs(['blog', '--inertia', 'svelte'])).toMatchObject({ kit: 'svelte', target: 'blog' })
    expect(parseCliArgs(['--live']).kit).toBe('live')
    expect(parseCliArgs(['--api']).kit).toBe('api')
    for (const framework of ['react', 'vue', 'svelte', 'solid', 'angular']) expect(parseCliArgs([`--inertia=${framework}`]).kit).toBe(framework)
  })

  test('flags and their negations', () => {
    expect(parseCliArgs(['app', '--pm', 'pnpm', '--no-install', '--no-git', '-f', '-y'])).toMatchObject({
      target: 'app', pm: 'pnpm', install: false, git: false, force: true, yes: true,
    })
    expect(parseCliArgs(['--pm=bun', '--install', '--git'])).toMatchObject({ pm: 'bun', install: true, git: true })
    expect(parseCliArgs(['-h']).help).toBe(true)
    expect(parseCliArgs(['--version']).version).toBe(true)
  })

  test.each([
    [['--inertia=vue', '--live'], 'Choose one stack: --inertia, --live or --api.'],
    [['--api', '--live'], 'Choose one stack: --inertia, --live or --api.'],
    [['--inertia=ember'], 'Unknown Inertia framework "ember": use react, vue, svelte, solid, angular.'],
    [['--inertia='], 'Unknown Inertia framework "": use react, vue, svelte, solid, angular.'],
    [['--pm', 'deno'], 'Unknown package manager "deno": use npm, pnpm, yarn, bun.'],
    [['--install', '--no-install'], 'Choose --install or --no-install, not both.'],
    [['--git', '--no-git'], 'Choose --git or --no-git, not both.'],
    [['one', 'two'], 'Expected one app name, got 2: one two.'],
    [['--typescript'], "Unknown option '--typescript'."],
  ])('%j is a usage error: %s', (argv, message) => {
    expect(() => parseCliArgs(argv)).toThrow(UsageError)
    expect(() => parseCliArgs(argv)).toThrow(message)
  })

  test('the help text lists every option and the npm "--" rule', () => {
    for (const option of ['--inertia[=<framework>]', '--live', '--api', '--pm', '--no-install', '--no-git', '--force', '--yes', '--help', '--version']) {
      expect(HELP).toContain(option)
    }
    expect(HELP).toContain('npm create oriel-app@latest blog -- --inertia=vue')
  })
})

describe('app names (npm package-name rules)', () => {
  test.each(['blog', 'my-app', 'app.v2', 'a_b', '2fa'])('%s is valid', (name) => {
    expect(invalidName(name)).toBeUndefined()
  })

  test.each([
    ['', 'the name is empty'],
    ['My-App', 'npm names are lowercase'],
    ['my app', 'npm names have no spaces'],
    ['.hidden', 'npm names can not start with a dot or an underscore'],
    ['_private', 'npm names can not start with a dot or an underscore'],
    ['app$(id)', 'npm names use only lowercase letters, digits, "-", "." and "_"'],
    ['a"b', 'npm names use only lowercase letters, digits, "-", "." and "_"'],
    ['blog~1', 'npm names use only lowercase letters, digits, "-", "." and "_"'],
    ['http', '"http" is a reserved name'],
    ['node_modules', '"node_modules" is a reserved name'],
    ['a'.repeat(215), 'npm names are at most 214 characters'],
  ])('%j is invalid: %s', (name, reason) => {
    expect(invalidName(name)).toBe(reason)
  })

  test('toValidName suggests a close valid name', () => {
    expect(toValidName('My App')).toBe('my-app')
    expect(toValidName('  .Blog!! ')).toBe('blog')
    expect(toValidName('http')).toBe('oriel-app')
    expect(toValidName('???')).toBe('oriel-app')
  })
})
