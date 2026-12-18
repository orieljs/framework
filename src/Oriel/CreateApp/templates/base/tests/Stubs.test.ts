import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { afterAll, expect, test } from 'vitest'

const root = join(import.meta.dirname, '..')
const copy = mkdtempSync(join(tmpdir(), 'oriel-stubs-'))
afterAll(() => rmSync(copy, { recursive: true, force: true }))

const skipped = (src: string): boolean => {
  const name = basename(src)
  const path = relative(root, src)
  return name === 'node_modules' || name === '.git' || name === '.env' || (path.startsWith('database') && /\.sqlite/.test(name))
}

test('every make: generator writes code that typechecks against the framework', () => {
  cpSync(root, copy, { recursive: true, filter: (src) => !skipped(src) })
  symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'))
  const run = (...args: string[]) => execFileSync(process.execPath, ['oriel', ...args], { cwd: copy, stdio: 'pipe' })
  run('make:model', 'Post', '-m', '-f', '-s', '-c')
  for (const [cmd, name] of [['make:controller', 'Admin/UserController'], ['make:job', 'SendReport'], ['make:listener', 'LogLogin'], ['make:event', 'OrderShipped'], ['make:mail', 'Welcome'], ['make:notification', 'InvoicePaid'], ['make:command', 'Prune'], ['make:middleware', 'EnsureAdmin'], ['make:policy', 'PostPolicy'], ['make:observer', 'PostObserver'], ['make:request', 'StorePostRequest'], ['make:rule', 'Uppercase'], ['make:cast', 'Json'], ['make:provider', 'BillingServiceProvider'], ['make:resource', 'PostResource'], ['make:resource', 'PostCollection'], ['make:test', 'PostTest']] as const) run(cmd, name)
  run('make:listener', 'ShipOrder', '--queued')
  expect(existsSync(join(copy, 'tests/Feature/Post.test.ts'))).toBe(true)
  // tsc prints its errors on stdout: they're the failure's message, with the signal if tsc was killed.
  const tsc = spawnSync(join(root, 'node_modules/.bin/tsc'), ['--noEmit', '-p', copy], { encoding: 'utf8' })
  expect(tsc.status, `tsc ended with ${tsc.status ?? tsc.signal}\n${tsc.stdout}${tsc.stderr}${tsc.error ?? ''}`).toBe(0)
}, 300_000)
