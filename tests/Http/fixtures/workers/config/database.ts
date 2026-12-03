import { join } from 'node:path'

// The defaults of a new app: a SQLite file, in WAL mode unless a key says otherwise.
export default {
  default: 'sqlite',
  connections: {
    sqlite: { driver: 'sqlite', database: join(import.meta.dirname, '../database/database.sqlite'), foreign_key_constraints: true },
  },
  migrations: { table: 'migrations' },
}
