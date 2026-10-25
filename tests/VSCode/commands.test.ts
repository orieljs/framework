import { describe, expect, test } from 'vitest'
import { commandLine, createdFiles, makeGenerators, shellLine, typesToRun } from '../../src/Oriel/VSCode/core/commands'
import { info } from './fixture'

describe('makeGenerators', () => {
  test("every make:* command of the app, with its arguments and options", () => {
    const generators = makeGenerators(info)
    const make = info.commands.filter((command) => command.name.startsWith('make:'))
    expect(generators.map((generator) => generator.name)).toEqual(make.map((command) => command.name).sort())
    const model = generators.find((generator) => generator.name === 'make:model')!
    expect(model.description).toMatch(/\S/)
    expect(model.arguments.map((argument) => argument.name)).toContain('name')
    expect(model.options.find((option) => option.name === 'migration')).toMatchObject({ shortcut: 'm', mode: 'flag' })
  })
})

describe('commandLine', () => {
  test('the runtime, oriel, the command, its arguments, then flags by shortcut or name and options with values', () => {
    expect(commandLine('node', 'make:model', { arguments: { name: 'Post' }, flags: ['m', 'c'], options: {} })).toEqual(['node', 'oriel', 'make:model', 'Post', '-m', '-c'])
    expect(commandLine('bun', 'make:controller', { arguments: { name: 'PostController' }, flags: ['resource'], options: { model: 'Post' } })).toEqual([
      'bun',
      'oriel',
      'make:controller',
      'PostController',
      '--resource',
      '--model=Post',
    ])
  })

  test('a value with spaces stays one argument: the array is never re-split', () => {
    expect(commandLine('node', 'make:mail', { arguments: { name: 'Order Shipped' }, flags: [], options: { subject: 'Your order' } })).toEqual([
      'node',
      'oriel',
      'make:mail',
      'Order Shipped',
      '--subject=Your order',
    ])
  })
})

describe('shellLine', () => {
  test('quotes for the terminal only what needs it', () => {
    expect(shellLine(['node', 'oriel', 'make:model', 'Post', '-m', '--model=Admin/Post'])).toBe('node oriel make:model Post -m --model=Admin/Post')
    expect(shellLine(['node', 'oriel', 'make:mail', 'Order Shipped', '--subject=It\'s "here"'])).toBe(`node oriel make:mail 'Order Shipped' '--subject=It'\\''s "here"'`)
  })

  test("in PowerShell, VS Code's terminal on Windows, a quote is doubled", () => {
    expect(shellLine(['node', 'oriel', 'make:mail', "It's", 'Post'], 'powershell')).toBe("node oriel make:mail 'It''s' Post")
  })
})

describe('typesToRun', () => {
  test('routes give route:types; controllers both with Inertia; pages inertia:types; anything else nothing', () => {
    expect(typesToRun('routes/web.ts', true)).toEqual(['route:types'])
    expect(typesToRun('routes\\api.ts', false)).toEqual(['route:types'])
    expect(typesToRun('app/Http/Controllers/PostController.ts', true)).toEqual(['route:types', 'inertia:types'])
    expect(typesToRun('app/Http/Controllers/PostController.ts', false)).toEqual(['route:types'])
    expect(typesToRun('resources/js/pages/Posts/Show.tsx', true)).toEqual(['inertia:types'])
    expect(typesToRun('resources/js/pages/Posts/Show.tsx', false)).toEqual([])
    expect(typesToRun('README.md', true)).toEqual([])
    expect(typesToRun('resources/js/oriel/routes.ts', true)).toEqual([])
  })
})

describe('createdFiles', () => {
  test("the files a make:* command reports, relative to the app", () => {
    const output = [
      'Model [/app/app/Models/Post.ts] created successfully.',
      'Migration [database/migrations/2026_10_25_042507_create_posts_table.ts] created successfully.',
      'Nothing else here.',
    ].join('\n')
    expect(createdFiles(output, '/app')).toEqual(['app/Models/Post.ts', 'database/migrations/2026_10_25_042507_create_posts_table.ts'])
    expect(createdFiles('Model already exists.', '/app')).toEqual([])
  })
})
