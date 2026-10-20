// The test's service URLs come from the environment, never from a file.
export default {
  default: 'sqlite',
  connections: {
    sqlite: { driver: 'sqlite', database: ':memory:' },
    mysql: { driver: 'mysql', url: process.env.DB_MYSQL_URL },
  },
  redis: { client: 'ioredis', cache: { url: process.env.REDIS_URL } },
}
