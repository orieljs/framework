import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { get } from 'node:http'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { HttpServerError } from '../../src/Oriel/Http/errors'
import { restartDelay, resolveWorkers } from '../../src/Oriel/Http/server/workers'
import { entryCommand, ROOT } from '../Console/support/runtime'

const isBun = (process.versions as { bun?: string }).bun !== undefined

test("resolveWorkers('auto') is the core count; 0, -1, 1.5 and \"x\" throw", () => {
  expect(resolveWorkers('auto')).toBe(availableParallelism())
  expect(resolveWorkers(1)).toBe(1)
  expect(resolveWorkers(3)).toBe(3)
  for (const bad of [0, -1, 1.5, 'x']) {
    expect(() => resolveWorkers(bad as never)).toThrow(new HttpServerError('workers is a whole number of 1 or more, or "auto".'))
  }
})

test('restartDelay() is 1 s, 2 s, 4 s … 30 s, and 0 after a worker lived 10 s', () => {
  expect([0, 1, 2, 3, 4, 5, 6, 7].map((quickDeaths) => restartDelay(quickDeaths))).toEqual([0, 1000, 2000, 4000, 8000, 16000, 30000, 30000])
})

// Real processes: the fixture app copied to a temporary folder, migrated, then `serve --workers=2` as its own process
// group, as a terminal runs it.
let dir: string
let primary: ChildProcess | undefined
let output = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-serve-workers-'))
  cpSync(join(import.meta.dirname, 'fixtures', 'workers'), dir, { recursive: true })
  // The copy resolves tsx and the framework's sources from the repository, as the suite does.
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir')
  output = ''
})

afterEach(async () => {
  if (primary?.pid !== undefined) {
    try {
      process.kill(-primary.pid, 'SIGKILL')
    } catch {
      // ESRCH: nothing in the group is left.
    }
    await sleep(200)
  }
  primary = undefined
  rmSync(dir, { recursive: true, force: true })
})

const exited = (child: ChildProcess) =>
  new Promise<number | null>((resolve) => (child.exitCode !== null ? resolve(child.exitCode) : child.once('exit', (code) => resolve(code))))

/** `oriel <args>` in the copy, as its own process group. */
function run(args: string[], env: Record<string, string> = {}): ChildProcess {
  const [command, argv] = entryCommand(join(dir, 'oriel.ts'), args)
  const child = spawn(command, argv, { cwd: dir, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout!.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr!.on('data', (chunk: Buffer) => (output += chunk.toString()))
  return child
}

async function migrate(): Promise<void> {
  expect(await exited(run(['migrate', '--force'])), output).toBe(0)
}

/** Migrates, starts `serve --workers=2 --port=0` and resolves its URL once it announces it. */
async function start(env: Record<string, string> = {}, options = ['--workers=2']): Promise<string> {
  await migrate()
  primary = run(['serve', ...options, '--port=0'], env)
  let url: string | undefined
  await vi.waitFor(
    () => {
      url = /Server running on \[(http:\/\/127\.0\.0\.1:\d+)\]/.exec(output)?.[1]
      expect(url, output).toBeDefined()
    },
    { timeout: 60_000, interval: 100 },
  )
  return url!
}

/** One GET on a connection of its own (Connection: close), so each request is handed to a worker afresh. */
function once(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = get(url, { agent: false, headers: { connection: 'close' } }, (response) => {
      let body = ''
      response.on('data', (chunk: Buffer) => (body += chunk.toString()))
      response.on('end', () => resolve({ status: response.statusCode!, body }))
    })
    request.on('error', reject)
    request.setTimeout(10_000, () => request.destroy(new Error(`${url} took over 10 s.`)))
  })
}

/** On Node 24 and later a process that is done ends without process.exit(): see endProcess(). */
const endByThemselves = process.versions.bun === undefined && Number(process.versions.node.split('.')[0]) >= 24

const pidOf = async (url: string) => (JSON.parse((await once(`${url}/pid`)).body) as { pid: number }).pid

async function pids(url: string, requests = 20): Promise<Set<number>> {
  const seen = new Set<number>()
  for (let i = 0; i < requests; i++) seen.add(await pidOf(url))
  return seen
}

/** Both workers' process ids, once both answer: serve announces itself when the first listens. */
async function bothWorkers(url: string): Promise<Set<number>> {
  let seen = new Set<number>()
  await vi.waitFor(async () => expect((seen = await pids(url, 10)).size).toBe(2), { timeout: 30_000, interval: 250 })
  return seen
}

/** `count` requests to `path` at once; their statuses. */
async function together(url: string, path: string, count = 200): Promise<number[]> {
  return Promise.all(Array.from({ length: count }, () => fetch(`${url}${path}`).then(async (response) => (await response.arrayBuffer(), response.status))))
}

describe.skipIf(isBun)('serve --workers (node:cluster)', { timeout: 120_000 }, () => {
  test('--workers=2 answers from two processes, neither the primary', async () => {
    const url = await start()
    expect(output).toContain(`Server running on [${url}] with 2 workers.`)
    const seen = await bothWorkers(url)
    expect(seen.has(primary!.pid!)).toBe(false)
  })

  test('a worker that dies is replaced, and every request meanwhile is answered', async () => {
    const url = await start()
    const before = await bothWorkers(url)
    const dead = JSON.parse((await once(`${url}/exit`)).body) as { pid: number }
    // From the moment it's gone (a request it held as it crashed is lost with it, as with any crash).
    await vi.waitFor(() => expect(() => process.kill(dead.pid, 0)).toThrow(), { timeout: 5000, interval: 10 })
    const statuses: number[] = []
    const after = new Set<number>()
    // Requests one after another for 2.5 s: the survivor answers until the new worker listens.
    const until = Date.now() + 2500
    while (Date.now() < until) {
      const answer = await once(`${url}/pid`)
      statuses.push(answer.status)
      after.add((JSON.parse(answer.body) as { pid: number }).pid)
    }
    expect(statuses.every((status) => status === 200)).toBe(true)
    expect(after.has(dead.pid)).toBe(false)
    const now = await bothWorkers(url)
    expect([...now].filter((pid) => !before.has(pid))).toHaveLength(1)
  })

  test('a worker that fails at boot before any listened ends serve with exit 1 and its error', async () => {
    await migrate()
    primary = run(['serve', '--workers=2', '--port=0'], { FAIL_BOOT: '1' })
    expect(await exited(primary)).toBe(1)
    expect(output).toContain('The fixture was told to fail at boot.')
    expect(output).toContain('A worker exited before it could listen (exit code 1).')
  })

  test('SIGTERM lets a request in flight finish, then every process exits 0', async () => {
    const url = await start({ REPORT_EXIT: '1' })
    const workers = await bothWorkers(url)
    const slow = once(`${url}/slow`)
    await sleep(300)
    process.kill(primary!.pid!, 'SIGTERM')
    expect(await slow).toEqual({ status: 200, body: '{"done":true}' })
    expect(await exited(primary!)).toBe(0)
    for (const pid of workers) expect(() => process.kill(pid, 0), `worker ${pid}`).toThrow()
    if (endByThemselves) expect(output).not.toContain('process.exit(')
  })

  test('without workers, SIGTERM ends the one process with 0 too', async () => {
    const url = await start({ REPORT_EXIT: '1' }, [])
    expect(await pidOf(url)).toBe(primary!.pid)
    primary!.kill('SIGTERM')
    expect(await exited(primary!)).toBe(0)
    if (endByThemselves) expect(output).not.toContain('process.exit(')
  })

  test('two workers counting in one file cache store lose no increment', async () => {
    const url = await start()
    await bothWorkers(url)
    await once(`${url}/reset`)
    expect(new Set(await together(url, '/count'))).toEqual(new Set([200]))
    expect(JSON.parse((await once(`${url}/hits`)).body)).toEqual({ hits: 200 })
  })

  test('two workers writing sessions to one SQLite file answer no "database is locked"', async () => {
    const url = await start()
    await bothWorkers(url)
    expect(new Set(await together(url, '/session'))).toEqual(new Set([200]))
    expect(output).not.toContain('database is locked')
  })

  test('two workers counting in one database cache store on a SQLite file lose no increment and throw nothing', async () => {
    const url = await start({ CACHE_STORE: 'database' })
    await bothWorkers(url)
    await once(`${url}/reset`)
    expect(new Set(await together(url, '/count'))).toEqual(new Set([200]))
    expect(JSON.parse((await once(`${url}/hits`)).body)).toEqual({ hits: 200 })
    expect(output).not.toMatch(/database is locked|SQLITE_BUSY/)
  })
})

describe.runIf(isBun && process.platform !== 'linux')('serve --workers on Bun outside Linux', { timeout: 120_000 }, () => {
  test('on Bun outside Linux, --workers=2 warns and serves one process', async () => {
    const url = await start()
    expect(output).toContain('Bun spreads connections across processes on Linux only: serving with one process.')
    expect([...(await pids(url, 10))]).toEqual([primary!.pid])
  })
})
