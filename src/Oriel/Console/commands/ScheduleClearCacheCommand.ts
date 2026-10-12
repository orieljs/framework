import { CacheManager, Schedule } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { Command } from '../Command'

/**
 * Laravel's schedule:clear-cache: deletes the locks withoutOverlapping() holds, so an event stuck behind a run that
 * was killed (the lock lasts 24 hours by default) runs again. Only events that call withoutOverlapping() are checked:
 * the others never take that lock.
 */
export class ScheduleClearCacheCommand extends Command {
  override readonly signature = 'schedule:clear-cache'
  override description = 'Delete the cached mutex files created by scheduler'

  override async handle(): Promise<number> {
    let cleared = false
    if (currentContainer()?.bound(CacheManager)) {
      const cache = inject(CacheManager)
      for (const event of inject(Schedule).events()) {
        if (!event.preventsOverlapping) continue
        const lock = cache.lock(event.mutexName(), event.expiresAt * 60)
        if (await lock.get()) {
          await lock.release()
          continue
        }
        this.info(`Deleting mutex for [${event.command ?? event.getSummaryForDisplay()}]`)
        await lock.forceRelease()
        cleared = true
      }
    }
    if (!cleared) this.info('No mutex files were found.')
    return 0
  }
}
