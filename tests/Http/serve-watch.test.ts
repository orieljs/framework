import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { entryCommand, ROOT } from '../Console/support/runtime'
import { claimPort } from '../../src/Oriel/Http/watch/port'

interface Answer {
  version: string
  pid: number
  greeting: string | null
}

let dir: string
let parent: ChildProcess | undefined
let output = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-serve-watch-'))
  cpSync(join(import.meta.dirname, 'fixtures', 'watch'), dir, { recursive: true })
  // The copy resolves tsx and the framework's sources from the repository, as the suite does.
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir')
  writeFileSync(join(dir, '.env'), 'GREETING=hello\n')
  output = ''
})

afterEach(async () => {
  // The whole group, even when the watcher has exited: a server it left running is still in the group.
  if (parent?.pid !== undefined) {
    try {
      process.kill(-parent.pid, 'SIGKILL')
    } catch {
      // ESRCH: nothing in the group is left.
    }
    await sleep(200)
  }
  parent = undefined
  rmSync(dir, { recursive: true, force: true })
})

/** Starts `serve --watch --port=0` in the copy, as its own process group (as a terminal runs it); resolves its URL. */
async function start(): Promise<string> {
  const [command, args] = entryCommand(join(dir, 'oriel.ts'), ['serve', '--watch', '--port=0'])
  const env = { ...process.env }
  delete env.GREETING
  parent = spawn(command, args, { cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  parent.stdout!.on('data', (chunk: Buffer) => (output += chunk.toString()))
  parent.stderr!.on('data', (chunk: Buffer) => (output += chunk.toString()))
  let url: string | undefined
  await vi.waitFor(
    () => {
      url = /Server running on \[(http:\/\/127\.0\.0\.1:\d+)\]/.exec(output)?.[1]
      expect(url, output).toBeDefined()
    },
    { timeout: 30_000, interval: 100 },
  )
  return url!
}

const answer = async (url: string): Promise<Answer | undefined> =>
  (await fetch(url, { signal: AbortSignal.timeout(2000) }).then((response) => response.json() as Promise<Answer>).catch(() => undefined))

/** Waits until the server answers with what `check` wants. */
async function until(url: string, check: (answer: Answer) => boolean): Promise<Answer> {
  let last: Answer | undefined
  await vi.waitFor(
    async () => {
      last = await answer(url)
      expect(last !== undefined && check(last), `${JSON.stringify(last)}\n${output}`).toBe(true)
    },
    { timeout: 30_000, interval: 200 },
  )
  return last!
}

const exited = (process: ChildProcess) =>
  new Promise<number | null>((resolve) => (process.exitCode !== null ? resolve(process.exitCode) : process.once('exit', (code) => resolve(code))))

const route = (version: string) => `import { Route } from '@orieljs/routing'\n\nRoute.get('/', () => ({ version: '${version}', pid: process.pid, greeting: process.env.GREETING ?? null }))\n`

// Real processes on the runtime running the suite: `serve --watch`, and the `serve` it starts after each change.
describe('serve --watch', { timeout: 120_000 }, () => {
  test('restarts on a route change and on an .env edit, on the same port, and survives a broken file', async () => {
    const url = await start()
    const first = await until(url, (body) => body.version === 'one')
    expect(first.greeting).toBe('hello')

    writeFileSync(join(dir, 'routes/web.ts'), route('two'))
    const second = await until(url, (body) => body.version === 'two')
    expect(second.pid).not.toBe(first.pid)
    expect(output).toContain('Application change detected in [routes/web.ts]. Restarting server...')

    writeFileSync(join(dir, '.env'), 'GREETING=bonjour\n')
    const third = await until(url, (body) => body.greeting === 'bonjour')
    expect(third.pid).not.toBe(second.pid)
    expect(output).toContain('Environment modified. Restarting server...')

    writeFileSync(join(dir, 'routes/web.ts'), "import { Route } from '@orieljs/routing'\n\nRoute.get('/', () => ({ version: 'broken' }\n")
    await vi.waitFor(() => expect(output).toMatch(/The server stopped \(exit code 1\)\. Waiting for changes before restarting\.\.\./), {
      timeout: 30_000,
      interval: 200,
    })
    expect(await answer(url)).toBeUndefined()

    writeFileSync(join(dir, 'routes/web.ts'), route('fixed'))
    const fixed = await until(url, (body) => body.version === 'fixed')
    expect(fixed.greeting).toBe('bonjour')
    // Every server it started listened on the port it claimed at the start.
    const urls = [...output.matchAll(/Server running on \[(http:\/\/[^\]]+)\]/g)].map((match) => match[1])
    expect(urls.length).toBeGreaterThanOrEqual(4)
    expect(new Set(urls)).toEqual(new Set([url]))
  })

  test('Ctrl+C reaches the server and this process: both stop, with exit code 0 and the port free', async () => {
    const url = await start()
    const { pid } = await until(url, (body) => body.version === 'one')
    const watcher = parent!
    process.kill(-watcher.pid!, 'SIGINT')
    expect(await exited(watcher)).toBe(0)
    expect(() => process.kill(pid, 0)).toThrow()
    expect(await claimPort('127.0.0.1', Number(new URL(url).port))).toBe(Number(new URL(url).port))
    expect(output).not.toContain('The server stopped')
  })

  test('a SIGTERM to this process alone (as concurrently sends) stops the server too', async () => {
    const url = await start()
    const { pid } = await until(url, (body) => body.version === 'one')
    const watcher = parent!
    watcher.kill('SIGTERM')
    expect(await exited(watcher)).toBe(0)
    expect(() => process.kill(pid, 0)).toThrow()
  })
})
