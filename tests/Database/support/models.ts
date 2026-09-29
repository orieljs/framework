import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { DatabaseManagerImpl, Model, SchemaBuilderToken, type ConnectionConfig, type DatabaseConfig, type SchemaBuilder } from '@orieljs/database'
import type { DriverName } from './drivers'

export interface TestDatabase {
  app: Container
  db: DatabaseManagerImpl
  schema: SchemaBuilder
  /** Queries run on the default connection since the last call (SQL with quotes and $n placeholders normalized). */
  queries(): string[]
  close(): Promise<void>
}

/** Normalizes SQL across drivers: no identifier quotes, `?` placeholders. */
export const normalizeSql = (sql: string): string => sql.replace(/[`"]/g, '').replace(/\$\d+/g, '?')

/**
 * An application container with a DatabaseManager for one driver, set as the global container so model statics
 * resolve it. Call close() in afterAll.
 */
export function useDatabase(driver: DriverName, config: ConnectionConfig, extra: Partial<DatabaseConfig> = {}): TestDatabase {
  const db = new DatabaseManagerImpl({ default: driver, connections: { [driver]: config }, ...extra })
  const app = new Container()
  app.instance(DatabaseManager, db)
  app.bind(SchemaBuilderToken, () => db.getSchemaBuilder())
  Container.setInstance(app)
  db.enableQueryLog()
  return {
    app,
    db,
    schema: db.getSchemaBuilder(),
    queries() {
      const log = db.getQueryLog().map((entry) => normalizeSql(entry.query))
      db.flushQueryLog()
      return log
    },
    async close() {
      Model.clearBootedModels()
      Container.setInstance(undefined)
      await db.disconnectAll()
    },
  }
}
