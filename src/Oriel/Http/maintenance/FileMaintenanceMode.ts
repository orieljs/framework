import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { MaintenanceMode, MaintenanceModeData } from '@orieljs/contracts'

/**
 * Laravel's FileBasedMaintenanceMode: the state in storage/framework/down, as JSON. One server only. With
 * `recheckAfter` (ms), `active()` and `data()` keep their last read that long (production passes 1000, so a request
 * doesn't touch the disk); `activate()` and `deactivate()` on this instance refresh it at once.
 */
export class FileMaintenanceMode implements MaintenanceMode {
  readonly #recheckAfter: number
  #read: { at: number; data: MaintenanceModeData | undefined } | undefined

  constructor(
    private readonly path: string,
    options: { recheckAfter?: number } = {},
  ) {
    this.#recheckAfter = options.recheckAfter ?? 0
  }

  /** Writes a temporary file beside it, then renames it into place, so a request never reads it half-written. */
  async activate(data: MaintenanceModeData): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(data, null, 4))
      await rename(temporary, this.path)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
    this.#read = undefined
  }

  async deactivate(): Promise<void> {
    await rm(this.path, { force: true })
    this.#read = undefined
  }

  async active(): Promise<boolean> {
    return (await this.data()) !== undefined
  }

  async data(): Promise<MaintenanceModeData | undefined> {
    const now = Date.now()
    if (this.#read !== undefined && now - this.#read.at < this.#recheckAfter) return this.#read.data
    const data = await this.#readFile()
    if (this.#recheckAfter > 0) this.#read = { at: now, data }
    return data
  }

  async #readFile(): Promise<MaintenanceModeData | undefined> {
    if (!existsSync(this.path)) return undefined
    try {
      return JSON.parse(await readFile(this.path, 'utf8')) as MaintenanceModeData
    } catch (error) {
      // Removed between the two calls: up.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      // A file cut short while being written still means down.
      return { status: 503 }
    }
  }
}
