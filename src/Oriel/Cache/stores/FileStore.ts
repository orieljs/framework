import { createHash } from 'node:crypto'
import { readlinkSync } from 'node:fs'
import { type FileHandle, link, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { LockTimeoutError } from '../errors'
import { deserialize, roundTrip, serialize } from '../serialize'
import type { Store } from '../Store'

/**
 * Unix-milliseconds sentinel for "forever" (13 digits, year 2286 — the same horizon as Laravel's FileStore
 * sentinel, just in milliseconds instead of seconds). Millisecond, not second, resolution: the test suite (and
 * Console's scheduler, which can pass sub-second-rounding-sensitive TTLs) relies on short TTLs like 0.05s
 * actually expiring within tens of milliseconds, which a whole-seconds timestamp can't represent.
 */
const FOREVER = 9999999999999

/**
 * How old a key's takeover mutex file must be before another process may assume its holder crashed. The
 * critical section it guards is one small read plus a rename, so anything this old is not a live holder.
 */
const MUTEX_STALE_MS = 10_000

/**
 * This machine as a lock names it: its host name and, on Linux, its PID namespace, so two containers that share a host
 * name (host networking) but not their process ids never judge each other's locks by process id.
 */
function lockHost(): string {
  if (process.platform !== 'linux') return hostname()
  try {
    return `${hostname()}:${readlinkSync('/proc/self/ns/pid')}`
  } catch {
    return hostname()
  }
}

const HOST = lockHost()

/** Whether the mutex's holder, named in its token (`host/pid/…`), is a process of this machine that has ended. */
function holderEnded(token: string): boolean {
  const [host, pid] = token.split('/')
  if (host !== HOST || pid === undefined || !/^\d+$/.test(pid)) return false
  try {
    process.kill(Number(pid), 0)
    return false
  } catch (error) {
    return errorCode(error) === 'ESRCH'
  }
}

/** How long increment() waits for a key's mutex another process holds before it gives up with LockTimeoutError. */
const MUTEX_WAIT_MS = 15_000

/** Each entry path's queue of increments in this process, so they wait in memory instead of polling each other. */
const queues = new Map<string, Promise<unknown>>()

interface Payload {
  expiresAt: number
  value: unknown
}

const now = (): number => Date.now()

const isLive = (payload: Payload | undefined): payload is Payload => payload !== undefined && payload.expiresAt > now()

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code

/**
 * Store impl at `storage/framework/cache/data`: hashed paths, atomic writes (temp file + rename). Reads never
 * delete anything: an expired or corrupt file is simply a miss, and is replaced by the next write.
 */
export class FileStore implements Store {
  constructor(
    private readonly directory: string,
    private readonly keyPrefix: string = '',
  ) {}

  private path(key: string): string {
    const hash = createHash('sha1').update(this.keyPrefix + key).digest('hex')
    return join(this.directory, hash.slice(0, 2), hash.slice(2, 4), hash)
  }

  private tempPath(path: string): string {
    return `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  }

  private encode(value: unknown, expiresAt: number): string {
    return `${this.header(expiresAt)}${serialize(roundTrip(value))}`
  }

  /** An entry's first 13 characters: when it expires, in whole milliseconds. */
  private header(expiresAt: number): string {
    return String(Math.min(Math.ceil(expiresAt), FOREVER)).padStart(13, '0')
  }

  /** Undefined for a missing or corrupt file; the payload (possibly expired) otherwise. */
  private async readPayload(path: string): Promise<Payload | undefined> {
    let raw: string
    try {
      raw = await readFile(path, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return undefined
      throw error
    }
    const header = raw.slice(0, 13)
    if (!/^\d{13}$/.test(header)) return undefined
    try {
      return { expiresAt: Number(header), value: deserialize(raw.slice(13)) }
    } catch {
      return undefined
    }
  }

  private async writeTemp(path: string, contents: string): Promise<string> {
    await mkdir(dirname(path), { recursive: true })
    const temp = this.tempPath(path)
    await writeFile(temp, contents)
    return temp
  }

  private async atomicWrite(path: string, contents: string): Promise<void> {
    const temp = await this.writeTemp(path, contents)
    try {
      await rename(temp, path)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }

  async get(key: string): Promise<unknown> {
    const payload = await this.readPayload(this.path(key))
    return isLive(payload) ? payload.value : undefined
  }

  async many(keys: string[]): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {}
    for (const key of keys) {
      const payload = await this.readPayload(this.path(key))
      if (isLive(payload)) result[key] = payload.value
    }
    return result
  }

  async put(key: string, value: unknown, seconds: number): Promise<boolean> {
    await this.atomicWrite(this.path(key), this.encode(value, now() + seconds * 1000))
    return true
  }

  async putForever(key: string, value: unknown): Promise<boolean> {
    await this.atomicWrite(this.path(key), this.encode(value, FOREVER))
    return true
  }

  /**
   * Exclusive create is the atomicity primitive, but the exclusive step is a hard link, not opening `path`
   * directly with `wx`: the full payload is written to a temp file first, then `link()`'d into place. `link()`
   * is atomic and fails `EEXIST` if the destination already exists, so no concurrent reader can ever observe a
   * half-written file at `path` — unlike creating `path` itself with `wx` and writing to it afterwards, which
   * leaves a window (between file creation and the write completing) where a concurrent `get()`/`add()` can read
   * an empty or truncated file and throw a JSON parse error instead of losing the race cleanly.
   *
   * If the key holds an expired or corrupt entry, the takeover happens under a per-key mutex (see
   * takeOverExpired), so two callers can never both replace it.
   */
  async add(key: string, value: unknown, seconds?: number): Promise<boolean> {
    const path = this.path(key)
    const expiresAt = seconds === undefined ? FOREVER : now() + seconds * 1000
    const temp = await this.writeTemp(path, this.encode(value, expiresAt))
    try {
      if (await this.linkExclusive(temp, path)) return true
      if (isLive(await this.readPayload(path))) return false
      return await this.takeOverExpired(path, temp)
    } finally {
      await rm(temp, { force: true })
    }
  }

  private async linkExclusive(from: string, to: string): Promise<boolean> {
    try {
      await link(from, to)
      return true
    } catch (error) {
      if (errorCode(error) === 'EEXIST') return false
      throw error
    }
  }

  /**
   * Replaces an expired or corrupt entry, holding `path + '.lock'` (created with the same link() trick) so only
   * one add() at a time can take it over. A caller that finds the mutex held loses without waiting: the holder
   * is replacing the entry right now, so at that moment the key is taken either way. Inside the mutex the entry
   * is re-read (it may have been replaced by a put() meanwhile), then removed and our file linked in: if anything
   * else creates the key in between (a put(), or an add() after a forget()), the link fails and we lose cleanly.
   */
  private async takeOverExpired(path: string, temp: string): Promise<boolean> {
    const mutex = `${path}.lock`
    const token = await this.acquireMutex(mutex)
    if (token === undefined) return false
    try {
      if (isLive(await this.readPayload(path))) return false
      await rm(path, { force: true })
      return await this.linkExclusive(temp, path)
    } finally {
      await this.releaseMutex(mutex, token)
    }
  }

  /** Returns our token once the mutex is held, or undefined if another live holder has it. */
  private async acquireMutex(mutex: string, retried = false): Promise<string | undefined> {
    const token = `${HOST}/${process.pid}/${Math.random().toString(36).slice(2)}`
    const temp = await this.writeTemp(mutex, token)
    try {
      if (await this.linkExclusive(temp, mutex)) return token
    } finally {
      await rm(temp, { force: true })
    }
    if (retried) return undefined
    const held = await this.readMutex(mutex)
    if (held === undefined) return this.acquireMutex(mutex, true) // released meanwhile
    if (now() - held.modified < MUTEX_STALE_MS && !holderEnded(held.token)) return undefined
    // Its holder crashed (or ended on this machine without letting go).
    return this.takeOverStale(mutex, held.token, token)
  }

  /**
   * The mutex as one file, read through one handle: looked up twice, a stale mutex's age could be paired with the token
   * of the live one that just replaced it. Undefined when there is none.
   */
  private async readMutex(mutex: string): Promise<{ token: string; modified: number } | undefined> {
    let file: FileHandle
    try {
      file = await open(mutex, 'r')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return undefined
      throw error
    }
    try {
      const { mtimeMs } = await file.stat()
      return { token: await file.readFile('utf8'), modified: mtimeMs }
    } finally {
      await file.close()
    }
  }

  /**
   * Puts our token in the stale mutex's place with one rename, so its path is never empty for a third waiter to link
   * into, and returns it; undefined when we lost. One waiter at a time may do it, holding a mutex of its own beside it
   * (`.takeover`, with the same rules, so one left by a crash is taken over too), and only while the stale token is still
   * there. Our file is written before that last look, so only the rename follows it: the holder of an old mutex may have
   * been asleep, not crashed, and let go at any moment.
   */
  private async takeOverStale(mutex: string, stale: string, ours: string): Promise<string | undefined> {
    const guard = `${mutex}.takeover`
    const held = await this.acquireMutex(guard)
    if (held === undefined) return undefined
    let temp: string | undefined
    try {
      temp = await this.writeTemp(mutex, ours)
      const current = await this.readMutex(mutex)
      if (current === undefined) return await this.acquireMutex(mutex, true) // released since we looked
      if (current.token !== stale) return undefined
      await rename(temp, mutex)
      return ours
    } catch (error) {
      // On Windows, a file another process has open can refuse it: we lose, and may try again.
      if (['ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(errorCode(error) ?? '')) return undefined
      throw error
    } finally {
      if (temp !== undefined) await rm(temp, { force: true })
      await this.releaseMutex(guard, held)
    }
  }

  /** Only removes the mutex if it is still ours (a stalled holder's mutex may have been cleared as stale). */
  private async releaseMutex(mutex: string, token: string): Promise<void> {
    try {
      if ((await readFile(mutex, 'utf8')) === token) await rm(mutex, { force: true })
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
    }
  }

  /**
   * Atomic for every process of this machine: one at a time per key, in this process through a queue and across
   * processes through the key's mutex file, so increments of one key at the same moment all count.
   */
  async increment(key: string, by: number): Promise<number> {
    const path = this.path(key)
    return this.#oneAtATime(path, key, async () => {
      const payload = await this.readPayload(path)
      const existing = isLive(payload) ? payload : undefined
      const current = existing && typeof existing.value === 'number' ? existing.value : 0
      const next = current + by
      await this.atomicWrite(path, this.encode(next, existing?.expiresAt ?? FOREVER))
      return next
    })
  }

  /** Runs `work` after this process's earlier work on the entry, holding the entry's mutex file. */
  async #oneAtATime<T>(path: string, key: string, work: () => Promise<T>): Promise<T> {
    const previous = queues.get(path) ?? Promise.resolve()
    const run = previous
      .catch(() => undefined)
      .then(async () => {
        const mutex = `${path}.lock`
        const token = await this.#waitForMutex(mutex, key)
        try {
          return await work()
        } finally {
          await this.releaseMutex(mutex, token)
        }
      })
    queues.set(path, run)
    try {
      return await run
    } finally {
      if (queues.get(path) === run) queues.delete(path)
    }
  }

  /** The mutex, polled every 5–15 ms while another process holds it (a crashed holder's is taken over), up to 15 s. */
  async #waitForMutex(mutex: string, key: string): Promise<string> {
    const deadline = now() + MUTEX_WAIT_MS
    for (;;) {
      const token = await this.acquireMutex(mutex)
      if (token !== undefined) return token
      if (now() >= deadline) throw new LockTimeoutError(key)
      await sleep(5 + Math.random() * 10)
    }
  }

  decrement(key: string, by: number): Promise<number> {
    return this.increment(key, -by)
  }

  /**
   * Writes the new expiry over the old one in the entry's own file and never the value, so a put() or a forget() at the
   * same moment stands: it replaced or removed the file, and the expiry goes to the one that is gone. Under the key's
   * mutex, as increment() is, so a count being rewritten doesn't bring the old expiry back.
   */
  async touch(key: string, seconds: number): Promise<boolean> {
    const path = this.path(key)
    return this.#oneAtATime(path, key, async () => {
      let file: FileHandle
      try {
        file = await open(path, 'r+')
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return false
        throw error
      }
      try {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(13), 0, 13, 0)
        const header = buffer.toString('latin1', 0, bytesRead)
        if (!/^\d{13}$/.test(header) || Number(header) <= now()) return false
        await file.write(this.header(now() + seconds * 1000), 0)
        return true
      } finally {
        await file.close()
      }
    })
  }

  async forget(key: string): Promise<boolean> {
    try {
      await rm(this.path(key))
      return true
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return false
      throw error
    }
  }

  /** Clears the whole directory, regardless of prefix — matches Laravel's FileStore::flush(). */
  async flush(): Promise<boolean> {
    await rm(this.directory, { recursive: true, force: true })
    await mkdir(this.directory, { recursive: true })
    return true
  }
}
