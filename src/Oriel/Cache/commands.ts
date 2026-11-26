import { CacheManager, type Application, type CommandContext, type ConsoleKernel } from '@orieljs/contracts'

const storeName = (command: CommandContext): string | undefined => {
  const given = command.argument('store')
  return typeof given === 'string' && given !== '' ? given : undefined
}

/** Laravel's `cache:clear` and `cache:forget`, on the default store or the one named. */
export function registerCacheCommands(kernel: ConsoleKernel, app: Application): void {
  kernel
    .command('cache:clear {store? : The name of the store you would like to clear}', async function (this: CommandContext) {
      let flushed: boolean
      try {
        flushed = await app.make(CacheManager).store(storeName(this)).flush()
      } catch (error) {
        this.error(error instanceof Error ? error.message : String(error))
        return 1
      }
      if (!flushed) {
        this.error('Failed to clear cache. Make sure you have the appropriate permissions.')
        return 1
      }
      this.info('Application cache cleared successfully.')
      return 0
    })
    .purpose('Flush the application cache')

  kernel
    .command(
      'cache:forget {key : The key to remove} {store? : The store to remove the key from}',
      async function (this: CommandContext) {
        const key = String(this.argument('key'))
        try {
          await app.make(CacheManager).store(storeName(this)).forget(key)
        } catch (error) {
          this.error(error instanceof Error ? error.message : String(error))
          return 1
        }
        this.info(`The [${key}] key has been removed from the cache.`)
        return 0
      },
    )
    .purpose('Remove an item from the cache')
}
