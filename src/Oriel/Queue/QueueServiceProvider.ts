import {
  BatchRepository,
  ConfigRepository,
  ConsoleKernel,
  DatabaseManager,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
  type Container,
  type FailedJobProvider as FailedJobProviderContract,
} from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { DatabaseBatchRepository } from './batching/DatabaseBatchRepository'
import { registerQueueCommands } from './console/commands'
import { queueConfigDefaults } from './config'
import { UnknownQueueDriverError } from './errors'
import { DatabaseFailedJobProvider } from './failed/DatabaseFailedJobProvider'
import { NullFailedJobProvider } from './failed/NullFailedJobProvider'
import { optionalString } from './payload'
import { QueueManager } from './QueueManager'

/** Builds the provider for `queue.failed.driver`: database-uuids / database (needs DatabaseManager) or null. */
export function makeFailedJobProvider(container: Container): FailedJobProviderContract {
  const config = container.make(ConfigRepository)
  const driver = String(config.get('queue.failed.driver', 'database-uuids'))
  if (driver === 'null') return new NullFailedJobProvider()
  if (driver !== 'database-uuids' && driver !== 'database') throw new UnknownQueueDriverError(driver)
  if (!container.bound(DatabaseManager)) return new NullFailedJobProvider()
  const database = optionalString(config.get('queue.failed.database')) || undefined
  const table = String(config.get('queue.failed.table', 'failed_jobs'))
  return new DatabaseFailedJobProvider(() => container.make(DatabaseManager).connection(database), table)
}

export class QueueServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(queueConfigDefaults(), 'queue')
    this.app.singleton(QueueManagerToken, (container) => new QueueManager(container))
    // inject(QueueManager) with the concrete class gets the same singleton, not a second manager.
    this.app.singleton(QueueManager, (container) => container.make(QueueManagerToken) as QueueManager)
    this.app.singleton(FailedJobProvider, (container) => makeFailedJobProvider(container))
    // At the end of the process: close the redis connections the queues opened (never builds a manager to do it).
    this.app.onShutdown(async () => {
      if (!this.app.resolved(QueueManagerToken)) return
      await (this.app.make(QueueManagerToken) as { disconnectAll?(): Promise<void> }).disconnectAll?.()
    })
    // Application providers register Database before Queue; without it, leave BatchRepository unbound so Bus
    // throws its own BatchingUnavailableError later.
    if (this.app.bound(DatabaseManager)) {
      this.app.singleton(BatchRepository, (container) => {
        const config = container.make(ConfigRepository)
        const database = optionalString(config.get('queue.batching.database')) || undefined
        const table = String(config.get('queue.batching.table', 'job_batches'))
        return new DatabaseBatchRepository(container, () => container.make(DatabaseManager).connection(database), table)
      })
    }
  }

  override boot(): void {
    if (this.app.bound(ConsoleKernel)) registerQueueCommands(this.app.make(ConsoleKernel), { app: this.app, container: this.app })
  }
}
