import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { MaintenanceMode, MaintenanceModeData } from '@orieljs/contracts'

/** Laravel's FileBasedMaintenanceMode: the state in storage/framework/down, as JSON. One server only. */
export class FileMaintenanceMode implements MaintenanceMode {
  constructor(private readonly path: string) {}

  async activate(data: MaintenanceModeData): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    await writeFile(this.path, JSON.stringify(data, null, 4))
  }

  async deactivate(): Promise<void> {
    await rm(this.path, { force: true })
  }

  async active(): Promise<boolean> {
    return existsSync(this.path)
  }

  async data(): Promise<MaintenanceModeData | undefined> {
    if (!existsSync(this.path)) return undefined
    try {
      return JSON.parse(await readFile(this.path, 'utf8')) as MaintenanceModeData
    } catch {
      // A file cut short while being written still means down.
      return { status: 503 }
    }
  }
}
