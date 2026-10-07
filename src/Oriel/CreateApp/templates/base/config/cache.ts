import { dirname, join } from 'node:path'
import { env, Str } from '@orieljs/framework'

const basePath = dirname(import.meta.dirname)

export default {
  default: env('CACHE_STORE', 'database'),
  stores: {
    array: { driver: 'array' },
    database: { driver: 'database', table: 'cache', lockTable: 'cache_locks' },
    file: { driver: 'file', path: join(basePath, 'storage/framework/cache/data') },
    redis: { driver: 'redis', connection: 'cache' },
  },
  prefix: env('CACHE_PREFIX', Str.slug(String(env('APP_NAME', 'oriel')), '_') + '_cache_'),
}
