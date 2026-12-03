import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { QueueManager } from '@orieljs/contracts'
import { defaultListenerOptions, Listener, type ListenerOptions, type SpawnWorker } from '@orieljs/queue'
import { afterEach, describe, expect, test, vi } from 'vitest'

/** A child process the test drives: write output, then exit. */
class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly signals: string[] = []
  /** What the child does when it gets a signal (nothing by default). */
  onKill: (signal: NodeJS.Signals) => void = () => {}

  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    this.signals.push(signal)
    this.onKill(signal)
    return true
  }

  /** Writes the output, ends both streams, then reports the exit, as a real child does. */
  finish(code = 0, stdout = '', stderr = ''): void {
    this.stdout.end(stdout)
    this.stderr.end(stderr)
    setImmediate(() => this.emit('close', code, null))
  }
}

interface Spawned {
  command: string
  args: string[]
  cwd: string
  child: FakeChild
}

/** A spawn that hands each new child to `onSpawn` (which finishes it at once unless told otherwise). */
function fakeSpawn(onSpawn: (child: FakeChild, index: number) => void = (child) => child.finish()) {
  const spawned: Spawned[] = []
  const spawn = ((command: string, args: string[], options: { cwd: string }) => {
    const child = new FakeChild()
    spawned.push({ command, args, cwd: options.cwd, child })
    onSpawn(child, spawned.length - 1)
    return child
  }) as unknown as SpawnWorker
  return { spawn, spawned }
}

/** A queue manager whose size() answers from a list, one answer per call (then 0). */
function queueSizes(...sizes: number[]) {
  const asked: string[] = []
  const manager = {
    connection: (name: string) => ({
      size: async (queue: string) => {
        asked.push(`${name}:${queue}`)
        return sizes.shift() ?? 0
      },
    }),
  } as unknown as QueueManager
  return { manager, asked }
}

const runtime = { command: '/usr/bin/node', args: ['/app/oriel'] }
const options = (overrides: Partial<ListenerOptions> = {}): ListenerOptions => ({ ...defaultListenerOptions(), sleep: 0, ...overrides })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Listener', () => {
  test("runs Laravel's queue:work --once command line, with the timeout too, from the app's folder", async () => {
    const { spawn, spawned } = fakeSpawn()
    const { manager } = queueSizes(1, 0)
    const listener = new Listener(manager, { commandPath: '/app', runtime, spawn })
    expect(await listener.listen('database', 'emails', options({ stopWhenEmpty: true, sleep: 3 }))).toBe(0)
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.command).toBe('/usr/bin/node')
    expect(spawned[0]!.args).toEqual([
      '/app/oriel',
      'queue:work',
      'database',
      '--once',
      '--name=default',
      '--queue=emails',
      '--backoff=0',
      '--memory=512',
      '--sleep=3',
      '--tries=1',
      '--timeout=60',
    ])
    expect(spawned[0]!.cwd).toBe('/app')
  })

  test('with stopWhenEmpty it checks every listed queue before each process, and stops once all are empty', async () => {
    const { spawn, spawned } = fakeSpawn()
    const { manager, asked } = queueSizes(2, 0, 1, 0, 0)
    const listener = new Listener(manager, { commandPath: '/app', runtime, spawn })
    expect(await listener.listen('redis', 'high,low', options({ stopWhenEmpty: true }))).toBe(0)
    expect(spawned).toHaveLength(2)
    expect(asked).toEqual(['redis:high', 'redis:high', 'redis:low', 'redis:high', 'redis:low'])
  })

  test("passes each process's output on line by line, stdout and stderr apart", async () => {
    const lines: string[] = []
    const { spawn } = fakeSpawn((child) => child.finish(0, '  RecordPid RUNNING\n  RecordPid 3ms DONE\nlast without a newline', 'Explode: Error\n'))
    const listener = new Listener(queueSizes(1, 0).manager, { commandPath: '/app', runtime, spawn, output: (type, line) => lines.push(`${type} ${line}`) })
    await listener.listen('database', 'default', options({ stopWhenEmpty: true }))
    expect(lines.sort()).toEqual(['err Explode: Error', 'out   RecordPid 3ms DONE', 'out   RecordPid RUNNING', 'out last without a newline'])
  })

  test('a character split across two chunks of output arrives whole', async () => {
    const lines: string[] = []
    const bytes = Buffer.from('  Café ✓ DONE\n')
    const cut = bytes.indexOf(Buffer.from('✓')) + 1
    const { spawn } = fakeSpawn((child) => {
      setImmediate(() => {
        child.stdout.write(bytes.subarray(0, cut))
        setImmediate(() => {
          child.stdout.end(bytes.subarray(cut))
          child.stderr.end()
          setImmediate(() => child.emit('close', 0, null))
        })
      })
    })
    const listener = new Listener(queueSizes(1, 0).manager, { commandPath: '/app', runtime, spawn, output: (type, line) => lines.push(`${type} ${line}`) })
    await listener.listen('database', 'default', options({ stopWhenEmpty: true }))
    expect(lines).toEqual(['out   Café ✓ DONE'])
  })

  test('a process still running after --timeout seconds is killed and reported, and the listener carries on', async () => {
    const lines: string[] = []
    const { spawn, spawned } = fakeSpawn((child, index) => {
      if (index === 0) child.onKill = () => child.finish(137)
      else child.finish()
    })
    const { manager } = queueSizes(1, 1, 0)
    const listener = new Listener(manager, { commandPath: '/app', runtime, spawn, output: (type, line) => lines.push(`${type} ${line}`) })
    expect(await listener.listen('database', 'default', options({ stopWhenEmpty: true, timeout: 0.05 }))).toBe(0)
    expect(spawned).toHaveLength(2)
    expect(spawned[0]!.child.signals).toEqual(['SIGKILL'])
    expect(lines).toContain(`err The process "/usr/bin/node /app/oriel queue:work database --once --name=default --queue=default --backoff=0 --memory=512 --sleep=0 --tries=1 --timeout=0.05" exceeded the timeout of 0.05 seconds.`)
  })

  test('stop() ends the loop: the running process gets the signal, no new one starts, and it returns 0', async () => {
    const { spawn, spawned } = fakeSpawn((child) => {
      child.onKill = () => child.finish()
      setImmediate(() => listener.stop('SIGTERM'))
    })
    const listener = new Listener(queueSizes().manager, { commandPath: '/app', runtime, spawn })
    expect(await listener.listen('database', 'default', options())).toBe(0)
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.child.signals).toEqual(['SIGTERM'])
  })

  test('a stop during the empty-queue check starts no process', async () => {
    const { spawn, spawned } = fakeSpawn()
    const manager = {
      connection: () => ({
        size: async () => {
          listener.stop('SIGTERM')
          return 1
        },
      }),
    } as unknown as QueueManager
    const listener = new Listener(manager, { commandPath: '/app', runtime, spawn })
    expect(await listener.listen('database', 'default', options({ stopWhenEmpty: true }))).toBe(0)
    expect(spawned).toHaveLength(0)
  })

  test("stops after a process when the listener's own heap reaches --memory (Laravel's stop())", async () => {
    const { spawn, spawned } = fakeSpawn()
    vi.spyOn(process, 'memoryUsage').mockReturnValue({ ...process.memoryUsage(), heapUsed: 600 * 1024 * 1024 })
    const listener = new Listener(queueSizes().manager, { commandPath: '/app', runtime, spawn })
    expect(await listener.listen('database', 'default', options({ memory: 512 }))).toBe(0)
    expect(spawned).toHaveLength(1)
  })

  test('a process that cannot be started stops the listener with the error', async () => {
    const spawn = (() => {
      const child = new FakeChild()
      setImmediate(() => child.emit('error', Object.assign(new Error('spawn /usr/bin/node ENOENT'), { code: 'ENOENT' })))
      return child
    }) as unknown as SpawnWorker
    const listener = new Listener(queueSizes().manager, { commandPath: '/app', runtime, spawn })
    await expect(listener.listen('database', 'default', options())).rejects.toThrow('ENOENT')
  })

  test('the default command line is this process: its runtime, its flags and its script', () => {
    const listener = new Listener(queueSizes().manager, { commandPath: '/app' })
    const [command, ...args] = listener.makeCommand('database', 'default', options())
    expect(command).toBe(process.execPath)
    expect(args.slice(0, process.execArgv.length + 2)).toEqual([...process.execArgv, process.argv[1], 'queue:work'])
  })
})

test('force passes --force to each queue:work, last', () => {
  const listener = new Listener(queueSizes().manager, { commandPath: '/app' })
  expect(listener.makeCommand('database', 'default', options({ force: true })).at(-1)).toBe('--force')
  expect(listener.makeCommand('database', 'default', options())).not.toContain('--force')
})
