/**
 * Laravel 11's config/queue.php defaults (without env() lookups, which belong in the app's config/queue.ts).
 * `connection`/`database` left undefined mean "the default database connection".
 */
export function queueConfigDefaults(): Record<string, unknown> {
  return {
    default: 'database',
    connections: {
      sync: { driver: 'sync' },
      database: { driver: 'database', connection: undefined, table: 'jobs', queue: 'default', retry_after: 90, after_commit: false },
      redis: { driver: 'redis', connection: 'default', queue: 'default', retry_after: 90, block_for: null, after_commit: false },
    },
    batching: { database: undefined, table: 'job_batches' },
    failed: { driver: 'database-uuids', database: undefined, table: 'failed_jobs' },
  }
}
