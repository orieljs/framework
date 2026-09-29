import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SessionHandler } from '@orieljs/contracts'
import { Str } from '@orieljs/support'

const VALID_ID = /^[a-zA-Z0-9]{40}$/

/**
 * Laravel's FileSessionHandler: one file per session in `path` (storage/framework/sessions).
 * Only 40-character alphanumeric ids are ever turned into a path, so an id can't escape the directory.
 */
export class FileSessionHandler implements SessionHandler {
  constructor(
    private readonly path: string,
    private readonly minutes: number,
    private readonly clock: () => number = Date.now,
  ) {}

  async read(id: string): Promise<string> {
    if (!VALID_ID.test(id)) return ''
    const file = join(this.path, id)
    try {
      const { mtimeMs } = await stat(file)
      if (mtimeMs < this.clock() - this.minutes * 60_000) return ''
      return await readFile(file, 'utf8')
    } catch {
      return ''
    }
  }

  async write(id: string, data: string): Promise<void> {
    if (!VALID_ID.test(id)) return
    await mkdir(this.path, { recursive: true })
    // Write then rename, so a concurrent read never sees a half-written file.
    const temporary = join(this.path, `.${id}.${Str.random(8)}.tmp`)
    await writeFile(temporary, data, 'utf8')
    await rename(temporary, join(this.path, id))
  }

  async destroy(id: string): Promise<void> {
    if (VALID_ID.test(id)) await rm(join(this.path, id), { force: true })
  }

  async gc(maxLifetimeSeconds: number): Promise<void> {
    const expiration = this.clock() - maxLifetimeSeconds * 1000
    const files = await readdir(this.path).catch(() => [] as string[])
    for (const file of files) {
      if (!VALID_ID.test(file)) continue
      const { mtimeMs } = await stat(join(this.path, file)).catch(() => ({ mtimeMs: Number.POSITIVE_INFINITY }))
      if (mtimeMs <= expiration) await rm(join(this.path, file), { force: true })
    }
  }
}
