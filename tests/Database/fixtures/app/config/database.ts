export default {
  default: 'sqlite',
  connections: {
    sqlite: { driver: 'sqlite', database: ':memory:' },
  },
}
