import { lstat, mkdir, symlink, unlink } from 'node:fs/promises'
import { dirname, relative } from 'node:path'
import type { Application, CommandContext, ConsoleKernel } from '@orieljs/contracts'

export const STORAGE_LINK_SIGNATURE =
  'storage:link {--relative : Create the symbolic link using relative paths} {--force : Recreate an existing symbolic link}'

/**
 * Laravel's `storage:link`, as a closure-command handler. `this` is Console's `CommandContext` —
 * the exact type `ConsoleKernel.command()`'s handler parameter expects, so no cast is needed to register it.
 */
export function storageLinkHandler(app: Application): (this: CommandContext) => Promise<number> {
  return async function (this: CommandContext): Promise<number> {
    const option = (name: string) => this.option(name) === true

    const link = app.publicPath('storage')
    const target = app.storagePath('app/public')

    try {
      const stats = await lstat(link)
      if (!option('force')) {
        this.info(`The [${link}] link already exists.`)
        return 0
      }
      if (!stats.isSymbolicLink()) {
        this.error(`The [${link}] link already exists and is not a symlink.`)
        return 1
      }
      await unlink(link)
    } catch {
      // No existing file at `link`: proceed to create it.
    }

    await mkdir(dirname(link), { recursive: true })
    const linkTarget = option('relative') ? relative(dirname(link), target) : target
    await symlink(linkTarget, link, 'dir')
    this.info(`The [${link}] link has been connected to [${target}].`)
    return 0
  }
}

/**
 * Registers `storage:link` on the console kernel as a closure command, with a real `oriel list` description.
 * `kernel.command()` returns `ClosureCommand`, so `.purpose()` is called directly, with no cast.
 */
export function registerStorageLinkCommand(kernel: ConsoleKernel, app: Application): void {
  kernel
    .command(STORAGE_LINK_SIGNATURE, storageLinkHandler(app))
    .purpose('Create the symbolic links configured for the application')
}
