import { env } from '@orieljs/config'

export default {
  default: env('DB_CONNECTION', 'sqlite'),
  connections: { sqlite: { driver: 'sqlite', database: ':memory:' } },
}
