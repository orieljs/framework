import { sql, type RawBuilder } from 'kysely'
import type { Connection } from '../Connection'
import { LogicError } from '../errors'
import { Blueprint } from './Blueprint'
import { SchemaGrammar, type ColumnInfo } from './Grammar'

/**
 * Laravel's Schema builder for one connection: Schema.create('posts', (t) => { t.id(); t.string('title') }).
 * Each blueprint compiles to one or more statements, run in order.
 */
export class SchemaBuilder {
  readonly grammar: SchemaGrammar

  constructor(
    protected readonly db: Connection,
    private readonly resolveConnection?: (name: string) => Connection,
  ) {
    this.grammar = SchemaGrammar.for(db.getDriverName(), db.getConfig())
  }

  getConnection(): Connection {
    return this.db
  }

  /** The schema builder of another connection: Schema.connection('pgsql').create(…). */
  connection(name: string): SchemaBuilder {
    if (!this.resolveConnection) throw new LogicError('This schema builder has no connection resolver.')
    return new SchemaBuilder(this.resolveConnection(name), this.resolveConnection)
  }

  async create(table: string, callback: (table: Blueprint) => void): Promise<void> {
    const blueprint = new Blueprint(table, true)
    callback(blueprint)
    await this.build(blueprint)
  }

  /** Changes an existing table: add columns, indexes and foreign keys, drop or rename columns. */
  async table(table: string, callback: (table: Blueprint) => void): Promise<void> {
    const blueprint = new Blueprint(table)
    callback(blueprint)
    await this.build(blueprint)
  }

  async drop(table: string): Promise<void> {
    await this.run([this.grammar.compileDrop(table)])
  }

  async dropIfExists(table: string): Promise<void> {
    await this.run([this.grammar.compileDropIfExists(table)])
  }

  async rename(from: string, to: string): Promise<void> {
    await this.run([this.grammar.compileRename(from, to)])
  }

  /** Runs a blueprint's statements. Also useful to inspect the DDL: grammar.compile(blueprint). */
  async build(blueprint: Blueprint): Promise<void> {
    await this.run(this.grammar.compile(blueprint))
  }

  /** The table names of the connection's database (or current schema on Postgres). */
  async getTables(): Promise<string[]> {
    const rows = (await this.db.execute<{ name: string }>(this.grammar.compileTables())).rows
    return rows.map((row) => String(row.name))
  }

  async hasTable(table: string): Promise<boolean> {
    return (await this.getTables()).includes(table)
  }

  async getColumns(table: string): Promise<ColumnInfo[]> {
    const rows = (await this.db.execute<Record<string, unknown>>(this.grammar.compileColumns(table))).rows
    return this.grammar.normalizeColumns(rows)
  }

  async getColumnListing(table: string): Promise<string[]> {
    return (await this.getColumns(table)).map((column) => column.name)
  }

  /** Case-insensitive, like Laravel. */
  async hasColumn(table: string, column: string): Promise<boolean> {
    return this.hasColumns(table, [column])
  }

  async hasColumns(table: string, columns: string[]): Promise<boolean> {
    const existing = (await this.getColumnListing(table)).map((name) => name.toLowerCase())
    return columns.every((column) => existing.includes(column.toLowerCase()))
  }

  async enableForeignKeyConstraints(): Promise<void> {
    await this.run([this.grammar.compileEnableForeignKeyConstraints()])
  }

  async disableForeignKeyConstraints(): Promise<void> {
    await this.run([this.grammar.compileDisableForeignKeyConstraints()])
  }

  /**
   * Runs fn with foreign key checks off. On MySQL and Postgres the connection is pinned (a transaction) so the
   * setting and fn's statements share one pooled connection; SQLite has a single connection already.
   */
  async withoutForeignKeyConstraints<R>(fn: () => Promise<R>): Promise<R> {
    const run = async () => {
      await this.disableForeignKeyConstraints()
      try {
        return await fn()
      } finally {
        await this.enableForeignKeyConstraints()
      }
    }
    return this.db.getDriverName() === 'sqlite' ? run() : this.db.transaction(run)
  }

  /** Drops every table (migrate:fresh). */
  async dropAllTables(): Promise<void> {
    const tables = await this.getTables()
    if (!tables.length) return
    if (this.db.getDriverName() === 'pgsql') {
      await this.run([sql`drop table ${sql.join(tables.map((table) => sql.id(table)))} cascade`])
      return
    }
    await this.withoutForeignKeyConstraints(async () => {
      for (const table of tables) await this.run([this.grammar.compileDrop(table)])
    })
  }

  private async run(statements: Array<RawBuilder<unknown>>): Promise<void> {
    for (const statement of statements) await this.db.execute(statement)
  }
}
