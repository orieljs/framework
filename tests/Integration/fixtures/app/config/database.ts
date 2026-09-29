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
    },
    pgsql: {
      driver: 'pgsql',
      url: env('DB_URL'),
      host: env('DB_HOST', '127.0.0.1'),
      port: env('DB_PORT', 5432),
      database: env('DB_DATABASE', 'oriel'),
      username: env('DB_USERNAME', 'root'),
      password: env('DB_PASSWORD', ''),
    },
    mysql: {
      driver: 'mysql',
      url: env('DB_URL'),
      host: env('DB_HOST', '127.0.0.1'),
      port: env('DB_PORT', 3306),
      database: env('DB_DATABASE', 'oriel'),
      username: env('DB_USERNAME', 'root'),
      password: env('DB_PASSWORD', ''),
    },
  },
  migrations: { table: 'migrations' },
  redis: {
    client: env('REDIS_CLIENT', 'ioredis'),
    default: {
      url: env('REDIS_URL'),
      host: env('REDIS_HOST', '127.0.0.1'),
      port: env('REDIS_PORT', 6379),
      password: env('REDIS_PASSWORD'),
      db: env('REDIS_DB', 0),
    },
    cache: {
      url: env('REDIS_URL'),
      host: env('REDIS_HOST', '127.0.0.1'),
      port: env('REDIS_PORT', 6379),
      password: env('REDIS_PASSWORD'),
      db: env('REDIS_CACHE_DB', 1),
    },
  },
}
