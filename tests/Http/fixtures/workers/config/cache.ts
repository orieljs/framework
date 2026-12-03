import { join } from 'node:path'

export default {
  default: process.env.CACHE_STORE ?? 'file',
  stores: {
    database: { driver: 'database', table: 'cache', lockTable: 'cache_locks' },
    file: { driver: 'file', path: join(import.meta.dirname, '../storage/framework/cache/data') },
  },
  prefix: 'workers_fixture_',
}
