import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { entryCommand, ROOT, runEntry, type RunResult } from '../Console/support/runtime'

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', 'shutdown', name)
const REDIS_URL = process.env.REDIS_URL
const DB_MYSQL_URL = process.env.DB_MYSQL_URL
// A fixed port for the shutdown fixture's server.
const PORT = 8911

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-shutdown-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const env = () => ({ SHUTDOWN_MARKER: join(dir, 'marker'), SHUTDOWN_LOG: join(dir, 'oriel.log') })
const marker = () => (existsSync(join(dir, 'marker')) ? readFileSync(join(dir, 'marker'), 'utf8') : '')
const messages = () =>
  readFileSync(join(dir, 'oriel.log'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as { msg: string }).msg)

/** Starts the fixture's server, requests /api/log once it listens, sends SIGTERM, and resolves when it has exited. */
function serveThenTerminate(): Promise<RunResult & { body: string }> {
  const [command, args] = entryCommand(fixture('serve.ts'))
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env(), SHUTDOWN_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let body = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`The server did not stop within 60 s.\n${stdout}\n${stderr}`))
    }, 60_000)
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
      if (!stdout.includes('Listening on') || body !== '') return
      body = 'pending'
      void fetch(`http://127.0.0.1:${PORT}/api/log`)
        .then((response) => response.text())
        .then((text) => {
          body = text
          child.kill('SIGTERM')
        }, reject)
    })
    child.once('error', reject)
    child.once('close', (status) => {
      clearTimeout(timer)
      resolve({ pid: child.pid, status, stdout, stderr, body })
    })
  })
}

// Real child processes on the runtime running the suite (Node through tsx, or Bun), with the framework's providers.
describe('the shutdown hook in real processes', { timeout: 90_000 }, () => {
  test('a CLI command runs the shutdown callbacks before it exits, keeping its exit code and its log line', async () => {
    const result = await runEntry(fixture('cli.ts'), ['shutdown:probe', '3'], env())
    expect(result.stderr).not.toContain('sonic boom')
    expect(result.stdout).toContain('Logged.')
    expect(result.status).toBe(3)
    expect(marker()).toBe('shutdown\n')
    expect(messages()).toEqual(['A line from the command'])
  })

  test('on SIGTERM the server closes, runs the shutdown callbacks and exits 0, keeping the request\'s log line', async () => {
    const result = await serveThenTerminate()
    expect(result.body).toBe('Logged.')
    expect(result.status).toBe(0)
    expect(marker()).toBe('shutdown\n')
    expect(messages()).toEqual(['A line from the request'])
  })

  test.skipIf(!REDIS_URL)('a script that used the redis cache ends by itself once the app has shut down', async () => {
    const result = await runEntry(fixture('script.ts'), [], { ...env(), SHUTDOWN_CACHE: 'redis' }, 30_000)
    expect(result.stdout).toContain('Shut down.')
    expect(result.status).toBe(0)
    expect(marker()).toBe('shutdown\n')
  })

  test.skipIf(!DB_MYSQL_URL)('a script that used a MySQL pool ends by itself once the app has shut down', async () => {
    const result = await runEntry(fixture('script.ts'), [], { ...env(), SHUTDOWN_DB: 'mysql' }, 30_000)
    expect(result.stdout).toContain('Shut down.')
    expect(result.status).toBe(0)
  })
})
