import { env } from '@orieljs/framework'

export default {
  default: env('QUEUE_CONNECTION', 'database'),
  connections: {
    sync: { driver: 'sync' },
    database: { driver: 'database', table: 'jobs', queue: 'default', retry_after: 90, after_commit: false },
    redis: {
      driver: 'redis',
      connection: 'default',
      queue: 'default',
      retry_after: 90,
      block_for: null,
      after_commit: false,
    },
  },
  batching: { database: env('DB_CONNECTION', 'sqlite'), table: 'job_batches' },
  failed: { driver: 'database-uuids', database: env('DB_CONNECTION', 'sqlite'), table: 'failed_jobs' },
}
