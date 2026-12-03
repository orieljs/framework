import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import * as framework from '@orieljs/framework'
import { Application } from '@orieljs/framework'
import { ConsoleKernel, Router } from '@orieljs/framework/contracts'
import type { BaseRouter } from '@orieljs/routing'
import ts from 'typescript'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { listFiles } from '../../src/Oriel/CreateApp/compose'

// The docs' tables that say they list everything: each first column, read from the page, against the code, both ways,
// so a new alias, facade, command or serve() option without a row fails here, and so does a row for one that's gone.

const root = join(import.meta.dirname, '../..')
const docs = (page: string) => readFileSync(join(root, 'docs', page), 'utf8')

/** The backticked names in column `index` (from 0) of the table whose header row starts with `header`. */
function column(page: string, header: string, index: number): string[] {
  const lines = docs(page).split('\n')
  const start = lines.findIndex((line) => line.startsWith(header))
  expect(start, `${page}: a table headed "${header}"`).toBeGreaterThan(-1)
  const names: string[] = []
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break
    const cell = line.split('|')[index + 1]!.trim()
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
  expect(sorted(column('middleware.md', '| Alias |', 0))).toEqual(sorted(aliases))
})

test('the facade table lists every facade', () => {
  const facades = Object.entries(framework)
    .filter(([, value]) => typeof (value as { getFacadeRoot?: unknown } | undefined)?.getFacadeRoot === 'function')
    .map(([name]) => name)
    // Inertia, Live and Notification are facades too, written as classes or objects of their own; NotificationFacade
    // is the object behind Notification's statics.
    .concat('Inertia', 'Live', 'Notification')
    .filter((name) => name !== 'NotificationFacade')
  expect(sorted(column('facades.md', '| Facade |', 0))).toEqual(sorted(facades))
})

test('the command table lists every command a new app has', () => {
  // A new app's own `inspire` (routes/console.ts) is the app's, not the framework's.
  const commands = Object.keys(app.make(ConsoleKernel).all()).filter((name) => name !== 'inspire')
  expect(sorted(column('console.md', '| Command |', 0))).toEqual(sorted(commands))
})

test('the serve() table lists every ServeOptions key', () => {
  const file = join(root, 'src/Oriel/Http/server/types.ts')
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const options = source.statements.find((node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === 'ServeOptions')
  expect(options, 'ServeOptions in src/Oriel/Http/server/types.ts').toBeDefined()
  const keys = options!.members.filter(ts.isPropertySignature).map((member) => member.name.getText(source))
  expect(sorted(column('deployment.md', '| Option |', 0))).toEqual(sorted(keys))
})

test("configuration.md's config/app.ts block is a new app's config/app.ts", () => {
  const page = readFileSync(join(root, 'docs/configuration.md'), 'utf8')
  const block = /```ts title="config\/app\.ts"\n([\s\S]*?)```/.exec(page)![1]
  expect(block).toBe(readFileSync(join(root, 'src/Oriel/CreateApp/templates/base/config/app.ts'), 'utf8'))
})

const templates = join(root, 'src/Oriel/CreateApp/templates')
const template = (path: string) => readFileSync(join(templates, path), 'utf8')

test("vite.md's React kit config is the kit's vite.config.ts", () => {
  expect(docs('vite.md')).toContain(template('react/vite.config.ts').trimEnd())
})

test("starter-kits.md's Inertia page list names every page", () => {
  const row = docs('starter-kits.md').split('\n').find((line) => line.startsWith('| `resources/js/pages` |'))!
  const listed = [...row.split('|')[2]!.matchAll(/`([^`]+)`/g)].map((match) => match[1]!)
  expect(sorted(listed)).toEqual(sorted(listFiles(join(templates, 'react/resources/js/pages')).map((file) => file.replace(/\.tsx$/, ''))))
})

test("starter-kits.md's Live kit table names every component, and app/Support/throttle.ts", () => {
  const page = docs('starter-kits.md')
  const start = page.indexOf('### The Live kit')
  const section = page.slice(start, page.indexOf('\n### ', start + 1))
  for (const file of listFiles(join(templates, 'live/app/Live'))) expect(section, file).toMatch(new RegExp(`\\b${basename(file, '.tsx')}\\b`))
  expect(section).toContain('`app/Support/throttle.ts`')
})

test("starter-kits.md's component class table names every class of app.css's components layer", () => {
  const css = template('web/resources/css/app.css')
  const classes = [...css.slice(css.indexOf('@layer components {')).matchAll(/^ {2}\.([a-z][a-z0-9-]*)/gm)].map((match) => match[1]!)
  expect(sorted(column('starter-kits.md', '| Group | Classes |', 1))).toEqual(sorted(classes))
})

test("starter-kits.md's route table names every named route of the Inertia kits", () => {
  const names = ['web', 'auth', 'settings'].flatMap((file) => [...template(`inertia/routes/${file}.ts`).matchAll(/\.name\('([^']+)'\)/g)].map((match) => match[1]!))
  expect(sorted(column('starter-kits.md', '| URI | Method | Route name |', 2))).toEqual(sorted(names))
})
