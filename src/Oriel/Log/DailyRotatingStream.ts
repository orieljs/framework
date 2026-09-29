import { createWriteStream, mkdirSync, readdirSync, rmSync, type WriteStream } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { Writable } from 'node:stream'
import { reportLogWriteFailure } from './writeFailure'

/** `YYYY-MM-DD` for the local calendar day of `date`. */
function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Writes to `<dir>/<stem>-<YYYY-MM-DD>.log`, switching files when the local calendar day changes and deleting files
 * older than `days` each time it rolls over. `now` is injectable so tests can simulate day boundaries without a
 * fake timer.
 */
export class DailyRotatingStream extends Writable {
  private readonly dir: string
  private readonly stem: string
  private currentDate = ''
  private stream: WriteStream | undefined
  /**
   * The in-flight `_write()`'s callback, if any, tagged with the exact child stream it was issued for. Resolved
   * either by that stream's own write completing or by that same stream's `'error'` listener, whichever comes
   * first, so a write can never hang on a broken destination. Scoping it to `stream` (rather than just tracking
   * "the current callback") matters across a rollover: a superseded stream can still emit a late `'error'` (e.g.
   * a failed flush during its fire-and-forget `end()`) after a write is already pending on the *new* stream, and
   * that stale error must only produce its own stderr notice, never resolve someone else's pending write.
   */
  private pending: { readonly stream: WriteStream; readonly callback: () => void } | undefined

  constructor(
    basePath: string,
    private readonly days: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    super()
    this.dir = dirname(basePath)
    this.stem = basename(basePath, extname(basePath) || undefined)
    mkdirSync(this.dir, { recursive: true })
  }

  private pathFor(date: string): string {
    return join(this.dir, `${this.stem}-${date}.log`)
  }

  private today(): string {
    return localDay(this.now())
  }

  /**
   * Opens the file at `path` and attaches an `'error'` listener so an I/O failure (disk full, EACCES, EISDIR, ...)
   * on this one child stream can never crash the process: it's reported as a one-line notice on `process.stderr`,
   * the stream is dropped (the next write reopens it), and it is never re-emitted on `this`.
   *
   * `protected` rather than `private` only so a test can subclass and capture the real child streams this opens
   * (node:fs's ESM module namespace can't be `vi.spyOn()`'d), to simulate a stream retired by rollover emitting a
   * late error while a write is already pending on its replacement.
   */
  protected openStream(path: string): WriteStream {
    const stream = createWriteStream(path, { flags: 'a' })
    stream.on('error', (error: Error) => {
      reportLogWriteFailure(path, error)
      if (this.stream === stream) this.stream = undefined
      if (this.pending?.stream === stream) {
        const { callback } = this.pending
        this.pending = undefined
        callback()
      }
    })
    return stream
  }

  private ensureStream(): WriteStream {
    const date = this.today()
    const dateChanged = date !== this.currentDate
    if (dateChanged || !this.stream) {
      this.stream?.end()
      this.currentDate = date
      this.stream = this.openStream(this.pathFor(date))
      if (dateChanged) this.prune()
    }
    return this.stream
  }

  /**
   * Deletes this channel's files dated before the oldest of the `days` most recent local days (today included).
   * Only names that are exactly `<stem>-<YYYY-MM-DD>.log` count, so a sibling channel sharing the prefix
   * (e.g. `oriel-worker-<date>.log` next to `oriel-<date>.log`) is never touched.
   */
  private prune(): void {
    if (this.days <= 0) return
    const prefix = `${this.stem}-`
    const now = this.now()
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (this.days - 1)).getTime()
    for (const file of readdirSync(this.dir)) {
      if (!file.startsWith(prefix) || !file.endsWith('.log')) continue
      const match = DATE_PATTERN.exec(file.slice(prefix.length, -'.log'.length))
      if (!match) continue
      const time = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
      if (time < cutoff) rmSync(join(this.dir, file), { force: true })
    }
  }

  override _write(chunk: unknown, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    const stream = this.ensureStream()
    this.pending = { stream, callback: () => callback() }
    stream.write(chunk as Uint8Array, encoding, () => {
      if (this.pending?.stream === stream) {
        this.pending = undefined
        callback()
      }
    })
  }

  override _final(callback: (error?: Error | null) => void): void {
    const stream = this.stream
    if (!stream) {
      callback()
      return
    }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      callback()
    }
    stream.once('finish', finish)
    stream.once('error', finish)
    stream.end()
  }
}
