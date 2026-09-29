import { DatabaseManager, type ModelInstance, type Row } from '@orieljs/contracts'
import * as db from '../Database/assertions'
import type { TableOrModel } from '../Database/assertions'
import { runCommand } from '../Database/traits'
import { MakesHttpRequests } from './MakesHttpRequests'

/** Laravel's InteractsWithDatabase: database assertions and seeding, plus the options RefreshDatabase reads. */
export abstract class InteractsWithDatabase extends MakesHttpRequests {
  /** Seed after RefreshDatabase/DatabaseMigrations migrate (Laravel's $seed). */
  seed = false
  /** Seed with this seeder class instead of DatabaseSeeder (Laravel's $seeder). */
  seeder: string | undefined = undefined
  /** Connections RefreshDatabase/DatabaseTransactions wrap in a transaction (undefined = the default connection). */
  connectionsToTransact: Array<string | undefined> = [undefined]

  protected get database(): DatabaseManager {
    return this.app.make(DatabaseManager)
  }

  async assertDatabaseHas(table: TableOrModel, data: Row, connection?: string): Promise<this> {
    await db.assertDatabaseHas(this.database, table, data, connection)
    return this
  }

  async assertDatabaseMissing(table: TableOrModel, data: Row, connection?: string): Promise<this> {
    await db.assertDatabaseMissing(this.database, table, data, connection)
    return this
  }

  async assertDatabaseCount(table: TableOrModel, count: number, connection?: string): Promise<this> {
    await db.assertDatabaseCount(this.database, table, count, connection)
    return this
  }

  async assertDatabaseEmpty(table: TableOrModel, connection?: string): Promise<this> {
    return this.assertDatabaseCount(table, 0, connection)
  }

  async assertModelExists(model: ModelInstance): Promise<this> {
    return this.assertDatabaseHas(model, { [model.getKeyName()]: model.getKey() })
  }

  async assertModelMissing(model: ModelInstance): Promise<this> {
    return this.assertDatabaseMissing(model, { [model.getKeyName()]: model.getKey() })
  }

  async assertSoftDeleted(table: TableOrModel, data: Row = {}, connection?: string, deletedAtColumn = 'deleted_at'): Promise<this> {
    await db.assertSoftDeleted(this.database, table, data, connection, deletedAtColumn)
    return this
  }

  async assertNotSoftDeleted(table: TableOrModel, data: Row = {}, connection?: string, deletedAtColumn = 'deleted_at'): Promise<this> {
    await db.assertNotSoftDeleted(this.database, table, data, connection, deletedAtColumn)
    return this
  }

  /** Runs `db:seed` (with a seeder class name, like Laravel's $this->seed(UserSeeder::class)). */
  async runSeeder(seeder?: string): Promise<this> {
    await runCommand(this.app, 'db:seed', seeder === undefined ? {} : { '--class': seeder })
    return this
  }
}
