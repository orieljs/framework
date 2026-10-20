import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, LogManager as LogManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { Log, LogServiceProvider } from '@orieljs/log'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-log-shutdown-'))
})
afterEach(() => {
  Container.setInstance(undefined)
  rmSync(base, { recursive: true, force: true })
})

async function makeApp(): Promise<Application> {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({}))
  await app.register(LogServiceProvider)
  await app.boot()
  return app
}

test('the app\'s shutdown writes out and closes the log files, so a line logged just before is kept', async () => {
  const app = await makeApp()
  Log.error('reported just before the exit')
  await app.shutdown()
  const [line] = readFileSync(join(base, 'storage/logs/oriel.log'), 'utf8').trim().split('\n')
  expect((JSON.parse(line!) as { msg: string }).msg).toBe('reported just before the exit')
})

test('a log manager that was never used is not built just to be flushed', async () => {
  const app = await makeApp()
  await app.shutdown()
  expect(app.resolved(LogManagerToken)).toBe(false)
})
