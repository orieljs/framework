// The test passes the SQLite file through the environment, so every run has its own.
export default {
  default: 'sqlite',
  connections: { sqlite: { driver: 'sqlite', database: process.env.LISTEN_DATABASE ?? ':memory:' } },
}
