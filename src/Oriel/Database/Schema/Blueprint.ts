import { ColumnDefinition, type ColumnAttributes, type ColumnType } from './ColumnDefinition'
import { ForeignIdColumnDefinition, ForeignKeyDefinition } from './ForeignKeyDefinition'

export type IndexType = 'primary' | 'unique' | 'index'

export type BlueprintCommand =
  | { name: 'create' }
  | { name: IndexType; columns: string[]; index: string }
  | { name: 'foreign'; foreign: ForeignKeyDefinition }
  | { name: 'dropColumn'; columns: string[] }
  | { name: 'renameColumn'; from: string; to: string }
  | { name: 'dropPrimary' | 'dropUnique' | 'dropIndex'; index: string }
  | { name: 'dropForeign'; index: string; columns?: string[] }
  | { name: 'rename'; to: string }
  | { name: 'drop' | 'dropIfExists' }

/**
 * The table definition passed to Schema.create()/Schema.table() callbacks, with Laravel's column types and
 * commands. It only records; the schema grammar turns it into DDL for one driver.
 */
export class Blueprint {
  readonly columns: ColumnDefinition[] = []
  readonly commands: BlueprintCommand[] = []

  constructor(
    readonly table: string,
    readonly creating = false,
  ) {
    if (creating) this.commands.push({ name: 'create' })
  }

  // ---------------------------------------------------------------- columns

  addColumn(type: ColumnType, name: string, attributes: Partial<ColumnAttributes> = {}): ColumnDefinition {
    const column = new ColumnDefinition({ type, name, ...attributes })
    this.columns.push(column)
    return column
  }

  /** An auto-incrementing unsigned big integer primary key (Laravel's id()). */
  id(column = 'id'): ColumnDefinition {
    return this.bigIncrements(column)
  }

  increments(column: string): ColumnDefinition {
    return this.addColumn('integer', column, { autoIncrement: true, unsigned: true })
  }

  bigIncrements(column: string): ColumnDefinition {
    return this.addColumn('bigInteger', column, { autoIncrement: true, unsigned: true })
  }

  integer(column: string, autoIncrement = false, unsigned = false): ColumnDefinition {
    return this.addColumn('integer', column, { autoIncrement, unsigned })
  }

  bigInteger(column: string, autoIncrement = false, unsigned = false): ColumnDefinition {
    return this.addColumn('bigInteger', column, { autoIncrement, unsigned })
  }

  mediumInteger(column: string, autoIncrement = false, unsigned = false): ColumnDefinition {
    return this.addColumn('mediumInteger', column, { autoIncrement, unsigned })
  }

  smallInteger(column: string, autoIncrement = false, unsigned = false): ColumnDefinition {
    return this.addColumn('smallInteger', column, { autoIncrement, unsigned })
  }

  tinyInteger(column: string, autoIncrement = false, unsigned = false): ColumnDefinition {
    return this.addColumn('tinyInteger', column, { autoIncrement, unsigned })
  }

  unsignedInteger(column: string): ColumnDefinition {
    return this.integer(column, false, true)
  }

  unsignedBigInteger(column: string): ColumnDefinition {
    return this.bigInteger(column, false, true)
  }

  unsignedSmallInteger(column: string): ColumnDefinition {
    return this.smallInteger(column, false, true)
  }

  unsignedTinyInteger(column: string): ColumnDefinition {
    return this.tinyInteger(column, false, true)
  }

  /** An unsigned big integer meant for a foreign key: t.foreignId('user_id').constrained().cascadeOnDelete(). */
  foreignId(column: string): ForeignIdColumnDefinition {
    const definition = new ForeignIdColumnDefinition({ type: 'bigInteger', name: column, unsigned: true }, (name) => this.foreign(name))
    this.columns.push(definition)
    return definition
  }

  string(column: string, length = 255): ColumnDefinition {
    return this.addColumn('string', column, { length })
  }

  char(column: string, length = 255): ColumnDefinition {
    return this.addColumn('char', column, { length })
  }

  text(column: string): ColumnDefinition {
    return this.addColumn('text', column)
  }

  mediumText(column: string): ColumnDefinition {
    return this.addColumn('mediumText', column)
  }

  longText(column: string): ColumnDefinition {
    return this.addColumn('longText', column)
  }

  boolean(column: string): ColumnDefinition {
    return this.addColumn('boolean', column)
  }

  date(column: string): ColumnDefinition {
    return this.addColumn('date', column)
  }

  dateTime(column: string, precision = 0): ColumnDefinition {
    return this.addColumn('dateTime', column, { precision })
  }

  time(column: string, precision = 0): ColumnDefinition {
    return this.addColumn('time', column, { precision })
  }

  timestamp(column: string, precision = 0): ColumnDefinition {
    return this.addColumn('timestamp', column, { precision })
  }

  /** Nullable created_at and updated_at. */
  timestamps(precision = 0): void {
    this.timestamp('created_at', precision).nullable()
    this.timestamp('updated_at', precision).nullable()
  }

  nullableTimestamps(precision = 0): void {
    this.timestamps(precision)
  }

  /** A nullable deleted_at timestamp for soft deletes. */
  softDeletes(column = 'deleted_at', precision = 0): ColumnDefinition {
    return this.timestamp(column, precision).nullable()
  }

  decimal(column: string, total = 8, places = 2): ColumnDefinition {
    return this.addColumn('decimal', column, { total, places })
  }

  float(column: string, precision = 53): ColumnDefinition {
    return this.addColumn('float', column, { precision })
  }

  double(column: string): ColumnDefinition {
    return this.addColumn('double', column)
  }

  json(column: string): ColumnDefinition {
    return this.addColumn('json', column)
  }

  jsonb(column: string): ColumnDefinition {
    return this.addColumn('jsonb', column)
  }

  uuid(column = 'uuid'): ColumnDefinition {
    return this.addColumn('uuid', column)
  }

  ulid(column = 'ulid'): ColumnDefinition {
    return this.addColumn('ulid', column)
  }

  binary(column: string): ColumnDefinition {
    return this.addColumn('binary', column)
  }

  enum(column: string, allowed: readonly string[]): ColumnDefinition {
    return this.addColumn('enum', column, { allowed })
  }

  /** remember_token varchar(100) null. */
  rememberToken(): ColumnDefinition {
    return this.string('remember_token', 100).nullable()
  }

  /** {name}_type + {name}_id, indexed together: the columns of a polymorphic relation. */
  morphs(name: string, indexName?: string): void {
    this.string(`${name}_type`)
    this.unsignedBigInteger(`${name}_id`)
    this.index([`${name}_type`, `${name}_id`], indexName)
  }

  nullableMorphs(name: string, indexName?: string): void {
    this.string(`${name}_type`).nullable()
    this.unsignedBigInteger(`${name}_id`).nullable()
    this.index([`${name}_type`, `${name}_id`], indexName)
  }

  // ---------------------------------------------------------------- indexes and keys

  primary(columns: string | string[], name?: string): void {
    this.indexCommand('primary', columns, name)
  }

  unique(columns: string | string[], name?: string): void {
    this.indexCommand('unique', columns, name)
  }

  index(columns: string | string[], name?: string): void {
    this.indexCommand('index', columns, name)
  }

  /** t.foreign('user_id').references('id').on('users') */
  foreign(columns: string | string[], name?: string): ForeignKeyDefinition {
    const list = [columns].flat()
    const foreign = new ForeignKeyDefinition(list, name ?? this.createIndexName('foreign', list))
    this.commands.push({ name: 'foreign', foreign })
    return foreign
  }

  // ---------------------------------------------------------------- changes to an existing table

  dropColumn(...columns: Array<string | string[]>): void {
    this.commands.push({ name: 'dropColumn', columns: columns.flat() })
  }

  renameColumn(from: string, to: string): void {
    this.commands.push({ name: 'renameColumn', from, to })
  }

  dropPrimary(name?: string): void {
    this.commands.push({ name: 'dropPrimary', index: name ?? `${this.table}_pkey` })
  }

  /** By name, or by columns (the conventional {table}_{columns}_unique name). */
  dropUnique(index: string | string[]): void {
    this.commands.push({ name: 'dropUnique', index: this.indexNameFor('unique', index) })
  }

  dropIndex(index: string | string[]): void {
    this.commands.push({ name: 'dropIndex', index: this.indexNameFor('index', index) })
  }

  /** By name, or by columns (the conventional name; SQLite needs the columns, it doesn't keep foreign key names). */
  dropForeign(index: string | string[]): void {
    const columns = Array.isArray(index) ? [...index] : undefined
    this.commands.push({ name: 'dropForeign', index: this.indexNameFor('foreign', index), ...(columns ? { columns } : {}) })
  }

  /** Drops the foreign key on the column, then the column. */
  dropConstrainedForeignId(column: string): void {
    this.dropForeign([column])
    this.dropColumn(column)
  }

  dropTimestamps(): void {
    this.dropColumn('created_at', 'updated_at')
  }

  dropSoftDeletes(column = 'deleted_at'): void {
    this.dropColumn(column)
  }

  dropRememberToken(): void {
    this.dropColumn('remember_token')
  }

  dropMorphs(name: string, indexName?: string): void {
    this.dropIndex(indexName ?? this.createIndexName('index', [`${name}_type`, `${name}_id`]))
    this.dropColumn(`${name}_type`, `${name}_id`)
  }

  rename(to: string): void {
    this.commands.push({ name: 'rename', to })
  }

  drop(): void {
    this.commands.push({ name: 'drop' })
  }

  dropIfExists(): void {
    this.commands.push({ name: 'dropIfExists' })
  }

  // ---------------------------------------------------------------- helpers

  /** The columns this blueprint adds (not the ones change() redefines). */
  addedColumns(): ColumnDefinition[] {
    return this.columns.filter((column) => !column.attributes.change)
  }

  /** The existing columns change() redefines (on a table being created, every column is added instead). */
  changedColumns(): ColumnDefinition[] {
    return this.creating ? [] : this.columns.filter((column) => column.attributes.change === true)
  }

  /** Laravel's default index name: {table}_{columns}_{type}, lowercased, with - and . replaced by _. */
  createIndexName(type: IndexType | 'foreign', columns: string[]): string {
    return `${this.table}_${columns.join('_')}_${type}`.toLowerCase().replace(/[-.]/g, '_')
  }

  /** The index commands implied by column modifiers (t.string('email').unique()), in column order. */
  fluentIndexCommands(): BlueprintCommand[] {
    const commands: BlueprintCommand[] = []
    for (const column of this.columns) {
      for (const type of ['primary', 'unique', 'index'] as const) {
        const value = column.attributes[type]
        if (!value) continue
        const index = typeof value === 'string' ? value : this.createIndexName(type, [column.name])
        commands.push({ name: type, columns: [column.name], index })
      }
    }
    return commands
  }

  private indexCommand(type: IndexType, columns: string | string[], name?: string): void {
    const list = [columns].flat()
    this.commands.push({ name: type, columns: list, index: name ?? this.createIndexName(type, list) })
  }

  private indexNameFor(type: IndexType | 'foreign', index: string | string[]): string {
    return Array.isArray(index) ? this.createIndexName(type, index) : index
  }
}
