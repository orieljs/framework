import type { Connection } from '../Connection'

export interface MigrationRecord {
  migration: string
  batch: number
}

/** The migrations table (id, migration, batch): which migration ran in which batch (Laravel's DatabaseMigrationRepository). */
export class MigrationRepository {
  constructor(
    protected readonly connection: Connection,
    readonly table = 'migrations',
  ) {}

  async repositoryExists(): Promise<boolean> {
    return this.connection.getSchemaBuilder().hasTable(this.table)
  }

  async createRepository(): Promise<void> {
    await this.connection.getSchemaBuilder().create(this.table, (table) => {
      table.increments('id')
      table.string('migration')
      table.integer('batch')
    })
  }

  async deleteRepository(): Promise<void> {
    await this.connection.getSchemaBuilder().dropIfExists(this.table)
  }

  /** Every migration that ran, oldest first. */
  async getRan(): Promise<string[]> {
    return (await this.query().orderBy('batch').orderBy('migration').pluck<string>('migration')).all()
  }

  /** The last `steps` migrations, newest first. */
  async getMigrations(steps: number): Promise<MigrationRecord[]> {
    return this.records(this.query().where('batch', '>=', 1).orderBy('batch', 'desc').orderBy('migration', 'desc').limit(steps))
  }

  /** The migrations of one batch, newest first. */
  async getMigrationsByBatch(batch: number): Promise<MigrationRecord[]> {
    return this.records(this.query().where('batch', batch).orderBy('migration', 'desc'))
  }

  /** The migrations of the last batch, newest first. */
  async getLast(): Promise<MigrationRecord[]> {
    return this.getMigrationsByBatch(await this.getLastBatchNumber())
  }

  /** migration name → batch. */
  async getMigrationBatches(): Promise<Record<string, number>> {
    const rows = await this.records(this.query().orderBy('batch').orderBy('migration'))
    return Object.fromEntries(rows.map((row) => [row.migration, row.batch]))
  }

  async log(migration: string, batch: number): Promise<void> {
    await this.query().insert({ migration, batch })
  }

  async delete(migration: string): Promise<void> {
    await this.query().where('migration', migration).delete()
  }

  async getNextBatchNumber(): Promise<number> {
    return (await this.getLastBatchNumber()) + 1
  }

  async getLastBatchNumber(): Promise<number> {
    return Number((await this.query().max('batch')) ?? 0)
  }

  private query() {
    return this.connection.table<MigrationRecord>(this.table)
  }

  private async records(query: ReturnType<MigrationRepository['query']>): Promise<MigrationRecord[]> {
    return (await query.get()).all().map((row) => ({ migration: String(row.migration), batch: Number(row.batch) }))
  }
}
