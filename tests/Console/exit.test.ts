import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { runEntry } from './support/runtime'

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
