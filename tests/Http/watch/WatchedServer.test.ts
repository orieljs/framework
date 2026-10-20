import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { FileWatcher } from '../../../src/Oriel/Http/watch/files'
import { WatchedServer, type SpawnServer, type WatchedServerOptions } from '../../../src/Oriel/Http/watch/WatchedServer'

/** A server process the test drives: it records the signals it gets and exits when told. */
class FakeChild extends EventEmitter {
  readonly signals: string[] = []
  exitCode: number | null = null
  signalCode: string | null = null
  /** What the process does on a signal: by default it exits, as serve does on SIGTERM. */
  onKill: (signal: string) => void = () => this.exit(0)

  constructor(readonly pid: number | undefined) {
    super()
  }

  kill(signal = 'SIGTERM'): boolean {
    this.signals.push(signal)
    setImmediate(() => this.onKill(signal))
    return true
  }

  exit(code: number | null, signal: string | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }
}

function harness(overrides: Partial<WatchedServerOptions> = {}) {
  const children: FakeChild[] = []
  const calls: { command: string; args: string[]; cwd: unknown; env: unknown; stdio: unknown }[] = []
  const lines: string[] = []
  let onChange: (files: string[]) => void = () => {}
  let watcherClosed = false
  const spawn = ((command: string, args: string[], options: { cwd?: unknown; env?: unknown; stdio?: unknown }) => {
    const child = new FakeChild(1000 + children.length)
    children.push(child)
    calls.push({ command, args, cwd: options.cwd, env: options.env, stdio: options.stdio })
    return child
  }) as unknown as SpawnServer
  const server = new WatchedServer({
    command: ['/usr/bin/node', '/app/oriel', 'serve', '--host=127.0.0.1', '--port=8000'],
    cwd: '/app',
    env: { APP_NAME: 'Blog' },
    watch: (callback): FileWatcher => {
      onChange = callback
      return { close: () => void (watcherClosed = true) }
    },
    info: (message) => void lines.push(`info: ${message}`),
    error: (message) => void lines.push(`error: ${message}`),
    spawn,
    signals: [],
    ...overrides,
  })
  return { server, children, calls, lines, change: (...files: string[]) => onChange(files), watcherClosed: () => watcherClosed }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

afterEach(() => {
  vi.useRealTimers()
})

describe('WatchedServer', () => {
  test('starts the server command in the folder with the environment, its output passed through, until stopped', async () => {
    const { server, children, calls, watcherClosed } = harness()
    const run = server.run()
    expect(calls).toEqual([
      {
        command: '/usr/bin/node',
        args: ['/app/oriel', 'serve', '--host=127.0.0.1', '--port=8000'],
        cwd: '/app',
        env: { APP_NAME: 'Blog' },
        stdio: ['ignore', 'inherit', 'inherit'],
      },
    ])
    server.stop()
    expect(await run).toBe(0)
    expect(children[0]!.signals).toEqual(['SIGTERM'])
    expect(watcherClosed()).toBe(true)
  })

  test('a change stops the server, waits until it has exited, then starts the next one', async () => {
    const { server, children, lines, change } = harness()
    const run = server.run()
    children[0]!.onKill = () => {}
    change('routes/web.ts', 'app/Models/Post.ts')
    expect(lines).toEqual(['info: Application change detected in [routes/web.ts]. Restarting server...'])
    expect(children[0]!.signals).toEqual(['SIGTERM'])
    await tick()
    expect(children).toHaveLength(1)
    children[0]!.exit(0)
    await tick()
    expect(children).toHaveLength(2)
    expect(lines).toHaveLength(1)
    server.stop()
    expect(await run).toBe(0)
  })

  test('an env file in the change says so, as Laravel does', async () => {
    const { server, lines, change, children } = harness()
    const run = server.run()
    change('config/app.ts', '.env')
    await vi.waitFor(() => expect(children).toHaveLength(2))
    expect(lines).toEqual(['info: Environment modified. Restarting server...'])
    server.stop()
    await run
  })

  test('changes during a restart are taken by the server it starts: no second restart, no second signal', async () => {
    const { server, children, lines, change } = harness()
    const run = server.run()
    children[0]!.onKill = () => {}
    change('routes/web.ts')
    change('routes/auth.ts')
    children[0]!.exit(0)
    await tick()
    expect(children).toHaveLength(2)
    expect(children[0]!.signals).toEqual(['SIGTERM'])
    expect(lines).toEqual(['info: Application change detected in [routes/web.ts]. Restarting server...'])
    server.stop()
    await run
  })

  test('a server that exits by itself is reported and the watcher carries on; the next change starts one', async () => {
    const { server, children, lines, change } = harness()
    const run = server.run()
    children[0]!.exit(1)
    await tick()
    expect(lines).toEqual(['error: The server stopped (exit code 1). Waiting for changes before restarting...'])
    change('app/Http/Controllers/PostController.ts')
    await tick()
    expect(children).toHaveLength(2)
    children[1]!.exit(null, 'SIGKILL')
    await tick()
    expect(lines.at(-1)).toBe('error: The server stopped (signal SIGKILL). Waiting for changes before restarting...')
    server.stop()
    expect(await run).toBe(0)
  })

  test('a server that does not stop in time is killed', async () => {
    const { server, children, lines, change } = harness({ stopTimeout: 30 })
    const run = server.run()
    children[0]!.onKill = (signal) => {
      if (signal === 'SIGKILL') children[0]!.exit(null, 'SIGKILL')
    }
    change('routes/web.ts')
    await vi.waitFor(() => expect(children).toHaveLength(2))
    expect(children[0]!.signals).toEqual(['SIGTERM', 'SIGKILL'])
    expect(lines).toContain('error: The server did not stop within 0.03 seconds and was killed.')
    server.stop()
    await run
  })

  test('a stop during a restart starts nothing more and resolves once the old server has exited', async () => {
    const { server, children, change } = harness()
    const run = server.run()
    children[0]!.onKill = () => {}
    change('routes/web.ts')
    server.stop()
    let done = false
    void run.then(() => (done = true))
    await tick()
    expect(done).toBe(false)
    children[0]!.exit(0)
    expect(await run).toBe(0)
    expect(children).toHaveLength(1)
    expect(children[0]!.signals).toEqual(['SIGTERM'])
  })

  test('a second stop kills the server at once', async () => {
    const { server, children } = harness()
    const run = server.run()
    children[0]!.onKill = (signal) => {
      if (signal === 'SIGKILL') children[0]!.exit(null, 'SIGKILL')
    }
    server.stop()
    server.stop()
    expect(await run).toBe(0)
    expect(children[0]!.signals).toEqual(['SIGTERM', 'SIGKILL'])
  })

  test('SIGINT, SIGTERM and SIGHUP to this process stop it; the listeners go once it has stopped', async () => {
    const before = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => process.listenerCount(signal))
    const { server, children } = harness({ signals: undefined })
    const run = server.run()
    expect(['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => process.listenerCount(signal))).toEqual(before.map((count) => count + 1))
    process.emit('SIGINT', 'SIGINT')
    expect(await run).toBe(0)
    expect(children[0]!.signals).toEqual(['SIGTERM'])
    expect(['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => process.listenerCount(signal))).toEqual(before)
  })

  test('a server that cannot be started is reported, and the next change tries again', async () => {
    const started: FakeChild[] = []
    const spawn = (() => {
      const child = new FakeChild(started.length === 0 ? undefined : 2000)
      if (started.length === 0) setImmediate(() => child.emit('error', Object.assign(new Error('spawn /usr/bin/node ENOENT'), { code: 'ENOENT' })))
      started.push(child)
      return child
    }) as unknown as SpawnServer
    const { server, lines, change } = harness({ spawn })
    const run = server.run()
    await tick()
    expect(lines).toEqual(['error: The server could not start (spawn /usr/bin/node ENOENT). Waiting for changes before restarting...'])
    change('routes/web.ts')
    await tick()
    expect(started).toHaveLength(2)
    server.stop()
    expect(await run).toBe(0)
    expect(started[1]!.signals).toEqual(['SIGTERM'])
  })
})
