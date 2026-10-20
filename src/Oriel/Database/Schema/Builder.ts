import { sql, type RawBuilder } from 'kysely'
import type { Connection } from '../Connection'
import { LogicError } from '../errors'
import { Blueprint } from './Blueprint'
import { isTableRebuild, SchemaGrammar, SqliteSchemaGrammar, type ColumnInfo, type ForeignKeyInfo, type IndexInfo } from './Grammar'
import { rebuildSqliteTable } from './SqliteTableRebuild'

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

  /**
   * Runs a blueprint's statements in order (inspect them with grammar.compile(blueprint)). On SQLite, a change to the
   * keys of an existing table rebuilds it from its live definition at its place in that order.
   */
  async build(blueprint: Blueprint): Promise<void> {
    for (const step of this.grammar.compileSteps(blueprint)) {
      if (isTableRebuild(step)) await rebuildSqliteTable(this.db, this.grammar as SqliteSchemaGrammar, step)
      else await this.db.execute(step)
    }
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

  /** The table's indexes, its primary key included (Laravel's getIndexes()). */
  async getIndexes(table: string): Promise<IndexInfo[]> {
    const rows = (await this.db.execute<Record<string, unknown>>(this.grammar.compileIndexes(table))).rows
    return this.grammar.normalizeIndexes(rows)
  }

  async getIndexListing(table: string): Promise<string[]> {
    return (await this.getIndexes(table)).map((index) => index.name)
  }

  /**
   * Whether the table has an index with this name, or on exactly these columns (in order). `type` narrows it:
   * 'primary', 'unique', or an index method such as 'btree'.
   */
  async hasIndex(table: string, index: string | string[], type?: string): Promise<boolean> {
    const wanted = type?.toLowerCase()
    return (await this.getIndexes(table)).some((value) => {
      const typeMatches = wanted === undefined || (wanted === 'primary' && value.primary) || (wanted === 'unique' && value.unique) || wanted === value.type
      const indexMatches = typeof index === 'string'
        ? value.name === index
        : value.columns.length === index.length && value.columns.every((column, i) => column === index[i])
      return indexMatches && typeMatches
    })
  }

  /** The table's foreign keys (Laravel's getForeignKeys()). */
  async getForeignKeys(table: string): Promise<ForeignKeyInfo[]> {
    const rows = (await this.db.execute<Record<string, unknown>>(this.grammar.compileForeignKeys(table))).rows
    return this.grammar.normalizeForeignKeys(rows)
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
