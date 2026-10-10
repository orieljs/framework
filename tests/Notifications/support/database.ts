import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Connection, DatabaseManagerImpl, Model, SchemaBuilderToken, type ConnectionConfig } from '@orieljs/database'
import { describe } from 'vitest'

export type NotifyDriver = 'sqlite' | 'pgsql'

/**
 * SQLite in memory always, and Postgres when DB_PG_URL is set. The `notifications` table name is the model's, so
 * Postgres runs in a schema of the test file's own; MySQL has no such schema here and isn't run (the SQL is the same
 * builder's, covered on the other two).
 */
const DRIVERS: Array<{ name: NotifyDriver; config: ConnectionConfig | undefined }> = [
  { name: 'sqlite', config: { driver: 'sqlite', database: ':memory:' } },
  { name: 'pgsql', config: process.env.DB_PG_URL ? { driver: 'pgsql', url: process.env.DB_PG_URL } : undefined },
]

export function describeEachDriver(title: string, suite: (driver: NotifyDriver, config: () => ConnectionConfig) => void): void {
  for (const { name, config } of DRIVERS) {
    describe.skipIf(config === undefined)(`${title} [${name}]`, () => suite(name, () => config!))
  }
}

export interface NotifyDatabase {
  db: DatabaseManagerImpl
  close(): Promise<void>
}

/**
 * A container with a DatabaseManager (set as the global container, so model statics resolve it) and two fresh
 * tables: `notify_users` and the `notifications` table of the base kit's migration.
 */
export async function useNotifyDatabase(driver: NotifyDriver, config: ConnectionConfig, schema: string): Promise<NotifyDatabase> {
  let connection = config
  if (driver === 'pgsql') {
    const admin = new Connection('admin', config)
    await admin.statement(`create schema if not exists "${schema}"`)
    await admin.disconnect()
    connection = { ...config, search_path: schema }
  }
  const db = new DatabaseManagerImpl({ default: driver, connections: { [driver]: connection } })
  const app = new Container()
  app.instance(DatabaseManager, db)
  app.bind(SchemaBuilderToken, () => db.getSchemaBuilder())
  Container.setInstance(app)
  const schemaBuilder = db.getSchemaBuilder()
  await schemaBuilder.dropIfExists('notifications')
  await schemaBuilder.dropIfExists('notify_users')
  await schemaBuilder.create('notify_users', (t) => {
    t.id()
    t.string('name')
    t.string('email')
    t.timestamps()
  })
  await schemaBuilder.create('notifications', (t) => {
    t.uuid('id').primary()
    t.string('type')
    t.morphs('notifiable')
    t.text('data')
    t.timestamp('read_at').nullable()
    t.timestamps()
  })
  return {
    db,
    async close() {
      Model.clearBootedModels()
      Container.setInstance(undefined)
      await db.disconnectAll()
    },
  }
}

/** A stored notification row, as the database channel writes it (data as JSON text). */
export function notificationRow(id: string, notifiable: { type: string; id: unknown }, createdAt: string, readAt: string | null = null, data: Record<string, unknown> = {}) {
  return {
    id,
    type: 'NewComment',
    notifiable_type: notifiable.type,
    notifiable_id: notifiable.id,
    data: JSON.stringify(data),
    read_at: readAt,
    created_at: createdAt,
    updated_at: createdAt,
  }
}
