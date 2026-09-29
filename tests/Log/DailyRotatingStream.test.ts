import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, type WriteStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DailyRotatingStream } from '@orieljs/log'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-log-daily-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

// Dates are built with local-time constructors: files are named after, and roll over on, local calendar days.
const write = (stream: DailyRotatingStream, line: string) =>
  new Promise<void>((resolve, reject) => stream.write(line, 'utf8', (error) => (error ? reject(error) : resolve())))

test('writes into a dated file named after the base path', async () => {
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 14, () => new Date(2026, 0, 15, 12, 0))
  await write(stream, 'line one\n')
  expect(readFileSync(join(dir, 'oriel-2026-01-15.log'), 'utf8')).toBe('line one\n')
})

test('rolls over to a new file when the date changes', async () => {
  let now = new Date(2026, 0, 15, 23, 59)
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 14, () => now)
  await write(stream, 'day one\n')
  now = new Date(2026, 0, 16, 0, 1)
  await write(stream, 'day two\n')

  expect(readFileSync(join(dir, 'oriel-2026-01-15.log'), 'utf8')).toBe('day one\n')
  expect(readFileSync(join(dir, 'oriel-2026-01-16.log'), 'utf8')).toBe('day two\n')
})

test('dates files by the local calendar day, even late in the evening', async () => {
  let now = new Date(2026, 0, 15, 0, 30)
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 14, () => now)
  await write(stream, 'early\n')
  now = new Date(2026, 0, 15, 23, 30)
  await write(stream, 'late\n')
  expect(readdirSync(dir)).toEqual(['oriel-2026-01-15.log'])
  expect(readFileSync(join(dir, 'oriel-2026-01-15.log'), 'utf8')).toBe('early\nlate\n')
})

test('appends to the same day file across multiple writes', async () => {
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 14, () => new Date(2026, 0, 15, 12, 0))
  await write(stream, 'a\n')
  await write(stream, 'b\n')
  expect(readFileSync(join(dir, 'oriel-2026-01-15.log'), 'utf8')).toBe('a\nb\n')
})

test('prunes files older than the retention window on rollover', async () => {
  let now = new Date(2026, 0, 1, 12, 0)
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 3, () => now)
  await write(stream, 'old\n')
  expect(existsSync(join(dir, 'oriel-2026-01-01.log'))).toBe(true)

  now = new Date(2026, 0, 10, 12, 0) // 9 days later, well past a 3-day retention window
  await write(stream, 'new\n')

  expect(existsSync(join(dir, 'oriel-2026-01-01.log'))).toBe(false)
  expect(existsSync(join(dir, 'oriel-2026-01-10.log'))).toBe(true)
})

test('pruning only touches files named exactly <base>-<YYYY-MM-DD>.log, never a sibling channel\'s files', async () => {
  writeFileSync(join(dir, 'oriel-worker-2026-01-01.log'), 'worker\n')
  writeFileSync(join(dir, 'oriel-2026-01-01.log'), 'old\n')
  writeFileSync(join(dir, 'oriel-2026-01-01.log.bak'), 'backup\n')
  let now = new Date(2026, 0, 9, 12, 0)
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 3, () => now)
  await write(stream, 'yesterday\n')
  now = new Date(2026, 0, 10, 12, 0)
  await write(stream, 'today\n')

  expect(readdirSync(dir).sort()).toEqual(['oriel-2026-01-01.log.bak', 'oriel-2026-01-09.log', 'oriel-2026-01-10.log', 'oriel-worker-2026-01-01.log'])
})

test('a retention of 0 (or less) never deletes anything', async () => {
  let now = new Date(2026, 0, 1, 12, 0)
  const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 0, () => now)
  await write(stream, 'old\n')
  now = new Date(2026, 5, 1, 12, 0)
  await write(stream, 'new\n')
  expect(readdirSync(dir).sort()).toEqual(['oriel-2026-01-01.log', 'oriel-2026-06-01.log'])
})

test('a failure to open the dated file reports a notice on stderr instead of crashing', async () => {
  // Pre-create a directory at the exact path the stream would open as a file, so the open fails with EISDIR.
  mkdirSync(join(dir, 'oriel-2026-01-15.log'))

  const stderrLines: string[] = []
  const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    stderrLines.push(String(chunk))
    return true
  })

  try {
    const stream = new DailyRotatingStream(join(dir, 'oriel.log'), 14, () => new Date(2026, 0, 15, 12, 0))
    await write(stream, 'line one\n') // resolves (never rejects/hangs) even though the underlying file can't open
    expect(stderrLines.some((line) => line.includes('oriel-2026-01-15.log') && line.includes('Unable to write log file'))).toBe(true)
  } finally {
    stderrSpy.mockRestore()
  }
})

// `openStream()` is `protected` specifically so this subclass can capture the real child streams it opens
// (node:fs's ESM module namespace can't be `vi.spyOn()`'d), giving direct access to a rolled-over "old" stream
// so it can be made to emit a late error, as a failed flush during its fire-and-forget end() would.
class ObservableDailyRotatingStream extends DailyRotatingStream {
  readonly created: WriteStream[] = []
  protected override openStream(path: string): WriteStream {
    const stream = super.openStream(path)
    this.created.push(stream)
    return stream
  }
}

test('a late error on a stream retired by rollover cannot resolve a write already pending on the new stream', async () => {
  const stderrLines: string[] = []
  const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    stderrLines.push(String(chunk))
    return true
  })

  try {
    let now = new Date(2026, 0, 15, 23, 59)
    const stream = new ObservableDailyRotatingStream(join(dir, 'oriel.log'), 14, () => now)
    await write(stream, 'day one\n')
    const oldStream = stream.created[0]!

    now = new Date(2026, 0, 16, 0, 1)

    let callCount = 0
    const dayTwoDone = new Promise<void>((resolve) => {
      stream.write('day two\n', 'utf8', () => {
        callCount += 1
        resolve()
      })
    })

    // The new stream's write is now in flight. A late error on the *retired* stream must be reported and
    // dropped, but must never resolve the callback that belongs to the write still pending on the new stream.
    oldStream.emit('error', new Error('late flush failure'))
    expect(callCount).toBe(0)

    await dayTwoDone
    expect(callCount).toBe(1)
    expect(readFileSync(join(dir, 'oriel-2026-01-16.log'), 'utf8')).toBe('day two\n')
    expect(stderrLines.some((line) => line.includes('late flush failure'))).toBe(true)
  } finally {
    stderrSpy.mockRestore()
  }
})
