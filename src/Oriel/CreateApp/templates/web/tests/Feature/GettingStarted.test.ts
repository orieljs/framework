import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, config, DiagnosingHealth, Route } from '@orieljs/framework'
import { EventDispatcher } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { afterEach, expect, test } from 'vitest'
import { User } from '../../app/Models/User'
import { GettingStarted, KIT_ROUTES } from '../../app/Support/GettingStarted'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

/** A temporary app/Models folder holding these files. */
function models(...files: string[]): string {
  const folder = mkdtempSync(join(tmpdir(), 'models-'))
  folders.push(folder)
  mkdirSync(folder, { recursive: true })
  for (const file of files) writeFileSync(join(folder, file), 'export {}\n')
  return folder
}

const done = (steps: { key: string; done: boolean }[]) => Object.fromEntries(steps.map((step) => [step.key, step.done]))

test('the checklist and the details are for the local environment only', async () => {
  const user = await User.factory().create()
  expect(await GettingStarted.for(user)).toBeNull()
  config({ 'app.env': 'production' })
  expect(await GettingStarted.for(user)).toBeNull()
  config({ 'app.env': 'local' })
  const data = await GettingStarted.for(user)
  expect(data?.steps.map((step) => step.key)).toEqual(['account', 'email', 'page', 'data', 'tests'])
  expect(data?.app.environment).toBe('local')
})

test('the five steps, in order, with the two real commands', async () => {
  const steps = GettingStarted.steps(await User.factory().create())
  expect(steps.map((step) => [step.title, step.command])).toEqual([
    ['Create your account', null],
    ['Verify your email', null],
    ['Add your first page', null],
    ['Store some data', 'node oriel make:model Post -m'],
    ['Run the tests', 'node oriel test'],
  ])
})

test('a new account: the account and the verified email are done', async () => {
  expect(done(GettingStarted.steps(await User.factory().create()))).toMatchObject({ account: true, email: true })
})

test('"Verify your email" follows email_verified_at', async () => {
  expect(done(GettingStarted.steps(await User.factory().unverified().create())).email).toBe(false)
})

test('"Add your first page" is done once the app names a route of its own', async () => {
  // A new app's routes, the framework's included, are none of its own.
  expect(GettingStarted.hasOwnRoute()).toBe(false)
  expect(GettingStarted.hasOwnRoute(KIT_ROUTES)).toBe(false)
  expect(GettingStarted.hasOwnRoute(['home', 'dashboard', 'posts.index'])).toBe(true)
  Route.get('/posts', () => 'posts').name('posts.index')
  expect(GettingStarted.hasOwnRoute()).toBe(true)
  expect(done(GettingStarted.steps(await User.factory().create())).page).toBe(true)
})

test('an unnamed route is not a page of its own yet', () => {
  expect(GettingStarted.hasOwnRoute(['home', undefined, 'dashboard', undefined])).toBe(false)
  expect(GettingStarted.hasOwnRoute([])).toBe(false)
})

test('"Store some data" is done once app/Models has a model besides User', () => {
  expect(GettingStarted.hasOwnModel(models('User.ts'))).toBe(false)
  expect(GettingStarted.hasOwnModel(models('User.ts', 'Post.ts'))).toBe(true)
  expect(GettingStarted.hasOwnModel(models('User.ts', 'models.d.ts', 'README.md'))).toBe(false)
  expect(GettingStarted.hasOwnModel(join(tmpdir(), 'no-such-models-folder'))).toBe(false)
})

test('"Run the tests" is never ticked by the server: the browser keeps the tick', async () => {
  expect(done(GettingStarted.steps(await User.factory().create())).tests).toBe(false)
})

test('the app details: environment, Oriel, the runtime, database, queue, mail and the health route', async () => {
  config({ 'app.env': 'local' })
  const runtime = process.versions.bun === undefined ? `Node ${process.versions.node}` : `Bun ${process.versions.bun}`
  const connection = String(config('database.default'))
  const driver = String(config(`database.connections.${connection}.driver`, connection))
  const names: Record<string, string> = { sqlite: 'SQLite', pgsql: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB' }
  const database = names[driver] ?? driver
  expect(await GettingStarted.details()).toEqual({
    environment: 'local',
    oriel: app().version,
    runtime,
    database,
    queue: String(config('queue.default')),
    mail: String(config('mail.default')),
    health: { path: '/up', healthy: true },
  })
})

test('the health line says so when a health check fails', async () => {
  app(EventDispatcher).listen(DiagnosingHealth, () => {
    throw new Error('The database is down.')
  })
  expect((await GettingStarted.details()).health).toEqual({ path: '/up', healthy: false })
})
