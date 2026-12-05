import { dirname, join } from 'node:path'
import { env } from '@orieljs/framework'

const basePath = dirname(import.meta.dirname)

export default {
  default: env('DB_CONNECTION', 'sqlite'),
  connections: {
    sqlite: {
      driver: 'sqlite',
      url: env('DB_URL'),
      // SQLite opens the path as given (relative to the working directory), so the default is absolute.
      database: env('DB_DATABASE', join(basePath, 'database/database.sqlite')),
      prefix: '',
      foreign_key_constraints: true,
      journal_mode: 'wal',
      synchronous: 'normal',
      busy_timeout: 5000,
    },
    pgsql: {
      driver: 'pgsql',
      url: env('DB_URL'),
      host: env('DB_HOST', '127.0.0.1'),
      port: Number(env('DB_PORT', 5432)),
      database: env('DB_DATABASE', 'oriel'),
      username: env('DB_USERNAME', 'root'),
      password: env('DB_PASSWORD', ''),
      // Connections each process keeps open; with serve --workers, each worker has its own pool.
      pool: { max: Number(env('DB_POOL_MAX', 10)) || 10 },
    },
    mysql: {
      driver: 'mysql',
      url: env('DB_URL'),
      host: env('DB_HOST', '127.0.0.1'),
      port: Number(env('DB_PORT', 3306)),
      database: env('DB_DATABASE', 'oriel'),
      username: env('DB_USERNAME', 'root'),
      password: env('DB_PASSWORD', ''),
      // Connections each process keeps open; with serve --workers, each worker has its own pool.
      pool: { max: Number(env('DB_POOL_MAX', 10)) || 10 },
    },
  },
  migrations: { table: 'migrations' },
  redis: {
    client: env('REDIS_CLIENT', 'ioredis'),
    default: { url: env('REDIS_URL'), host: env('REDIS_HOST', '127.0.0.1'), port: Number(env('REDIS_PORT', 6379)), password: env('REDIS_PASSWORD'), db: Number(env('REDIS_DB', 0)) },
    cache: { url: env('REDIS_URL'), host: env('REDIS_HOST', '127.0.0.1'), port: Number(env('REDIS_PORT', 6379)), password: env('REDIS_PASSWORD'), db: Number(env('REDIS_CACHE_DB', 1)) },
  },
}
