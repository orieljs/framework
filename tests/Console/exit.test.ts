import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { entryCommand, ROOT, runEntry } from './support/runtime'

const entry = join(import.meta.dirname, 'fixtures', 'exit', 'oriel.ts')
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-console-exit-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const messages = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as { msg: string }).msg)

// One real child process per test, on the runtime running the suite (Node through tsx, or Bun).
describe('a command that logs and exits at once', { timeout: 60_000 }, () => {
  test('writes its line to the single channel and exits 0', async () => {
    const path = join(dir, 'oriel.log')
    const result = await runEntry(entry, ['log:line'], { EXIT_LOG_CHANNEL: 'single', EXIT_LOG_PATH: path })
    expect(result.stderr).not.toContain('sonic boom')
    expect(result.stdout).toContain('Logged.')
    expect(result.status).toBe(0)
    expect(messages(path)).toEqual(['A line from the command'])
  })

  test("keeps the command's own exit code", async () => {
    const path = join(dir, 'oriel.log')
    const result = await runEntry(entry, ['log:line', '3'], { EXIT_LOG_CHANNEL: 'single', EXIT_LOG_PATH: path })
    expect(result.status).toBe(3)
    expect(messages(path)).toEqual(['A line from the command'])
  })

  test('writes its line to the daily channel', async () => {
    const result = await runEntry(entry, ['log:line'], { EXIT_LOG_CHANNEL: 'daily', EXIT_LOG_PATH: join(dir, 'oriel.log') })
    expect(result.status).toBe(0)
    const files = readdirSync(dir).filter((file) => /^oriel-\d{4}-\d\d-\d\d\.log$/.test(file))
    expect(files).toHaveLength(1)
    expect(messages(join(dir, files[0]!))).toEqual(['A line from the command'])
  })

  test('a log file that cannot be opened is reported, and the exit code stays 0', async () => {
    writeFileSync(join(dir, 'not-a-dir'), '')
    const path = join(dir, 'not-a-dir', 'oriel.log')
    const result = await runEntry(entry, ['log:line'], { EXIT_LOG_CHANNEL: 'single', EXIT_LOG_PATH: path })
    expect(result.stderr).toContain(`Unable to write log file ${path}`)
    expect(result.stderr).not.toContain('sonic boom')
    expect(result.status).toBe(0)
    expect(existsSync(path)).toBe(false)
  })
})

// On Node 24 and later process.exit() can wait forever for a thread that waits for it (nodejs/node#67596).
describe.runIf(process.versions.bun === undefined && Number(process.versions.node.split('.')[0]) >= 24)('on Node 24 and later, without process.exit()', { timeout: 60_000 }, () => {
  const watched = join(import.meta.dirname, 'fixtures', 'exit', 'watched.ts')

  test("a command's process ends by itself", async () => {
    for (const code of ['0', '3']) {
      const { status, stdout } = await runEntry(watched, ['log:line', code])
      expect(stdout).toContain('Logged.')
      expect(stdout).not.toContain('process.exit')
      expect(status).toBe(Number(code))
    }
  })

  test('an app that fails as it boots prints the error, and its process ends by itself with 1', async () => {
    const { status, stdout, stderr } = await runEntry(watched, ['log:line'], { FAIL_BOOT: '1' })
    expect(stderr).toContain('The fixture was told to fail at boot.')
    expect(stdout).not.toContain('process.exit')
    expect(status).toBe(1)
  })

  test('schedule:work ends by itself on SIGTERM, without waiting for the next minute', async () => {
    const [command, args] = entryCommand(watched, ['schedule:work'])
    const child = spawn(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] })
    let stdout = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
      if (stdout.includes('Running scheduled tasks') && !child.killed) child.kill('SIGTERM')
    })
    expect(await new Promise((resolve) => child.once('close', resolve))).toBe(0)
    expect(stdout).toContain('Stopped.')
    expect(stdout).not.toContain('process.exit')
  })
})
