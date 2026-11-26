import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as framework from '@orieljs/framework'
import { Application } from '@orieljs/framework'
import { ConsoleKernel, Router } from '@orieljs/framework/contracts'
import type { BaseRouter } from '@orieljs/routing'
import ts from 'typescript'
import { afterAll, beforeAll, expect, test } from 'vitest'

// The docs' tables that say they list everything: each first column, read from the page, against the code, both ways,
// so a new alias, facade, command or serve() option without a row fails here, and so does a row for one that's gone.

const root = join(import.meta.dirname, '../..')
const docs = (page: string) => readFileSync(join(root, 'docs', page), 'utf8')

/** The first column's backticked names of the table whose header row starts with `header`. */
function firstColumn(page: string, header: string): string[] {
  const lines = docs(page).split('\n')
  const start = lines.findIndex((line) => line.startsWith(header))
  expect(start, `${page}: a table headed "${header}"`).toBeGreaterThan(-1)
  const names: string[] = []
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break
    const cell = line.split('|')[1]!.trim()
    names.push(...[...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]!))
  }
  return names
}

const sorted = (names: Iterable<string>) => [...new Set(names)].sort()

let dir: string
let app: Application

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-docs-lists-'))
  app = await Application.configure({ basePath: dir }).create()
  await app.boot()
})
afterAll(async () => {
  await app.terminate()
  rmSync(dir, { recursive: true, force: true })
})

test('the alias table lists every middleware alias', () => {
  // The aliases are on Oriel's router, past the Router contract.
  const aliases = Object.keys((app.make(Router) as unknown as BaseRouter).getMiddleware())
  expect(sorted(firstColumn('middleware.md', '| Alias |'))).toEqual(sorted(aliases))
})

test('the facade table lists every facade', () => {
  const facades = Object.entries(framework)
    .filter(([, value]) => typeof (value as { getFacadeRoot?: unknown } | undefined)?.getFacadeRoot === 'function')
    .map(([name]) => name)
    // Inertia, Live and Notification are facades too, written as classes or objects of their own; NotificationFacade
    // is the object behind Notification's statics.
    .concat('Inertia', 'Live', 'Notification')
    .filter((name) => name !== 'NotificationFacade')
  expect(sorted(firstColumn('facades.md', '| Facade |'))).toEqual(sorted(facades))
})

test('the command table lists every command a new app has', () => {
  // A new app's own `inspire` (routes/console.ts) is the app's, not the framework's.
  const commands = Object.keys(app.make(ConsoleKernel).all()).filter((name) => name !== 'inspire')
  expect(sorted(firstColumn('console.md', '| Command |'))).toEqual(sorted(commands))
})

test('the serve() table lists every ServeOptions key', () => {
  const file = join(root, 'src/Oriel/Http/server/types.ts')
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const options = source.statements.find((node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === 'ServeOptions')
  expect(options, 'ServeOptions in src/Oriel/Http/server/types.ts').toBeDefined()
  const keys = options!.members.filter(ts.isPropertySignature).map((member) => member.name.getText(source))
  expect(sorted(firstColumn('deployment.md', '| Option |'))).toEqual(sorted(keys))
})
