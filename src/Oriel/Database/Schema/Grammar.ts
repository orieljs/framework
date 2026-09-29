import { sql, type RawBuilder } from 'kysely'
import type { DriverName } from '@orieljs/contracts'
import type { ConnectionConfig } from '../Connectors/dialect'
import { LogicError } from '../errors'
import { Expression, rawWithBindings } from '../Query/Expression'
import type { Blueprint, BlueprintCommand } from './Blueprint'
import type { ColumnDefinition } from './ColumnDefinition'
import type { ForeignKeyDefinition } from './ForeignKeyDefinition'

type Sql = RawBuilder<unknown>

/** One column of an existing table, as reported by Schema.getColumns(). */
export interface ColumnInfo {
  name: string
  /** The base type, lowercased: 'varchar', 'bigint', 'int8', 'tinyint', 'timestamp', … (driver-specific). */
  type_name: string
  /** The full type, lowercased: 'varchar(255)', 'tinyint(1)', 'timestamp(0) without time zone', … */
  type: string
  nullable: boolean
  default: string | null
  auto_increment: boolean
}

const join = (parts: Sql[], separator = ', '): Sql => sql.join(parts, sql.raw(separator))
const columnList = (columns: readonly string[]): Sql => join(columns.map((column) => sql.id(column)))

/**
 * Turns a Blueprint into DDL for one driver (Laravel's Schema\Grammars). Identifiers go through sql.id();
 * default values and comments are quoted literals (sql.lit); only DB.raw() defaults are written as-is.
 */
export abstract class SchemaGrammar {
  abstract readonly driver: DriverName

  constructor(protected readonly config: Partial<ConnectionConfig> = {}) {}

  static for(driver: DriverName, config: Partial<ConnectionConfig> = {}): SchemaGrammar {
    if (driver === 'pgsql') return new PostgresSchemaGrammar(config)
    if (driver === 'mysql') return new MySqlSchemaGrammar(config)
    return new SqliteSchemaGrammar(config)
  }

  /** Every statement for the blueprint: create/add first, then commands in order, then indexes from column modifiers. */
  compile(blueprint: Blueprint): Sql[] {
    const statements: Sql[] = []
    const commands = [...blueprint.commands, ...blueprint.fluentIndexCommands()]
    const handled = new Set<BlueprintCommand>()
    if (blueprint.creating) {
      statements.push(this.compileCreate(blueprint, commands, handled))
    } else if (blueprint.columns.length) {
      statements.push(...this.compileAdd(blueprint, commands, handled))
    }
    for (const command of commands) {
      if (command.name === 'create' || handled.has(command)) continue
      statements.push(...this.compileCommand(blueprint, command))
    }
    if (blueprint.creating || blueprint.columns.length) statements.push(...this.compileComments(blueprint))
    return statements
  }

  protected compileCreate(blueprint: Blueprint, _commands: BlueprintCommand[], _handled: Set<BlueprintCommand>): Sql {
    return sql`create table ${sql.id(blueprint.table)} (${join(blueprint.columns.map((column) => this.columnDefinition(column)))})`
  }

  protected compileAdd(blueprint: Blueprint, _commands: BlueprintCommand[], _handled: Set<BlueprintCommand>): Sql[] {
    return blueprint.columns.map((column) => sql`alter table ${sql.id(blueprint.table)} add column ${this.columnDefinition(column)}`)
  }

  protected compileCommand(blueprint: Blueprint, command: BlueprintCommand): Sql[] {
    const table = sql.id(blueprint.table)
    switch (command.name) {
      case 'primary':
        return [sql`alter table ${table} add primary key (${columnList(command.columns)})`]
      case 'unique':
        return [this.compileUnique(blueprint, command.index, command.columns)]
      case 'index':
        return [this.compileIndex(blueprint, command.index, command.columns)]
      case 'foreign':
        return [sql`alter table ${table} add constraint ${sql.id(command.foreign.indexName)} ${this.foreignKeyClause(command.foreign)}`]
      case 'dropColumn':
        return command.columns.map((column) => sql`alter table ${table} drop column ${sql.id(column)}`)
      case 'renameColumn':
        return [sql`alter table ${table} rename column ${sql.id(command.from)} to ${sql.id(command.to)}`]
      case 'dropPrimary':
        return [this.compileDropPrimary(blueprint, command.index)]
      case 'dropUnique':
        return [this.compileDropUnique(blueprint, command.index)]
      case 'dropIndex':
        return [this.compileDropIndex(blueprint, command.index)]
      case 'dropForeign':
        return [this.compileDropForeign(blueprint, command.index)]
      case 'rename':
        return [this.compileRename(blueprint.table, command.to)]
      case 'drop':
        return [this.compileDrop(blueprint.table)]
      case 'dropIfExists':
        return [this.compileDropIfExists(blueprint.table)]
      case 'create':
        return []
    }
  }

  compileRename(from: string, to: string): Sql {
    return sql`alter table ${sql.id(from)} rename to ${sql.id(to)}`
  }

  compileDrop(table: string): Sql {
    return sql`drop table ${sql.id(table)}`
  }

  compileDropIfExists(table: string): Sql {
    return sql`drop table if exists ${sql.id(table)}`
  }

  protected compileUnique(blueprint: Blueprint, index: string, columns: string[]): Sql {
    return sql`alter table ${sql.id(blueprint.table)} add constraint ${sql.id(index)} unique (${columnList(columns)})`
  }

  protected compileIndex(blueprint: Blueprint, index: string, columns: string[]): Sql {
    return sql`create index ${sql.id(index)} on ${sql.id(blueprint.table)} (${columnList(columns)})`
  }

  protected compileDropPrimary(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop constraint ${sql.id(index)}`
  }

  protected compileDropUnique(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop constraint ${sql.id(index)}`
  }

  protected compileDropIndex(_blueprint: Blueprint, index: string): Sql {
    return sql`drop index ${sql.id(index)}`
  }

  protected compileDropForeign(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop constraint ${sql.id(index)}`
  }

  protected compileComments(_blueprint: Blueprint): Sql[] {
    return []
  }

  /** `foreign key ("user_id") references "users" ("id") on delete cascade` */
  protected foreignKeyClause(foreign: ForeignKeyDefinition): Sql {
    return sql`foreign key (${columnList(foreign.columns)}) ${this.referencesClause(foreign)}`
  }

  /** `references "users" ("id") on delete cascade on update …` */
  protected referencesClause(foreign: ForeignKeyDefinition): Sql {
    if (!foreign.referencedTable) {
      throw new LogicError(`Foreign key [${foreign.indexName}] has no referenced table: call on('table') or constrained().`)
    }
    const parts: Sql[] = [sql`references ${sql.id(foreign.referencedTable)} (${columnList(foreign.referencedColumns)})`]
    if (foreign.deleteAction) parts.push(sql.raw(`on delete ${foreign.deleteAction}`))
    if (foreign.updateAction) parts.push(sql.raw(`on update ${foreign.updateAction}`))
    return join(parts, ' ')
  }

  /** `"name" type modifiers` */
  columnDefinition(column: ColumnDefinition): Sql {
    return join([sql`${sql.id(column.name)} ${this.type(column)}`, ...this.modifiers(column)], '')
  }

  protected abstract type(column: ColumnDefinition): Sql
  protected abstract modifiers(column: ColumnDefinition): Sql[]

  /** Laravel's getDefaultValue(): raw expressions as-is, booleans as '1'/'0', everything else as a quoted literal. */
  protected defaultValue(value: unknown): Sql {
    if (value instanceof Expression) return rawWithBindings(value.value, value.bindings)
    if (typeof value === 'boolean') return sql.lit(value ? '1' : '0')
    return sql.lit(String(value))
  }

  protected nullable(column: ColumnDefinition): Sql {
    return sql.raw(column.attributes.nullable ? ' null' : ' not null')
  }

  protected default(column: ColumnDefinition): Sql | undefined {
    const value = column.attributes.default
    return value === undefined || value === null ? undefined : sql` default ${this.defaultValue(value)}`
  }

  protected enumCheck(column: ColumnDefinition, type: string): Sql {
    const allowed = join((column.attributes.allowed ?? []).map((value) => sql.lit(value)))
    return sql`${sql.raw(type)} check (${sql.id(column.name)} in (${allowed}))`
  }

  // ---------------------------------------------------------------- introspection

  abstract compileTables(): Sql
  abstract compileColumns(table: string): Sql
  abstract normalizeColumns(rows: Array<Record<string, unknown>>, tableSql?: string): ColumnInfo[]
  abstract compileEnableForeignKeyConstraints(): Sql
  abstract compileDisableForeignKeyConstraints(): Sql
}

const present = (parts: Array<Sql | undefined>): Sql[] => parts.filter((part): part is Sql => part !== undefined)

export class SqliteSchemaGrammar extends SchemaGrammar {
  readonly driver = 'sqlite' as const

  /** SQLite can't add keys to an existing table, so primary and foreign keys go inside create table. */
  protected override compileCreate(blueprint: Blueprint, commands: BlueprintCommand[], handled: Set<BlueprintCommand>): Sql {
    const parts = blueprint.columns.map((column) => this.columnDefinition(column))
    for (const command of commands) {
      if (command.name === 'primary') {
        parts.push(sql`primary key (${columnList(command.columns)})`)
        handled.add(command)
      } else if (command.name === 'foreign') {
        parts.push(this.foreignKeyClause(command.foreign))
        handled.add(command)
      }
    }
    return sql`create table ${sql.id(blueprint.table)} (${join(parts)})`
  }

  /** New columns may carry an inline `references` clause (the only foreign key SQLite can add later). */
  protected override compileAdd(blueprint: Blueprint, commands: BlueprintCommand[], handled: Set<BlueprintCommand>): Sql[] {
    return blueprint.columns.map((column) => {
      const foreign = commands.find(
        (command): command is Extract<BlueprintCommand, { name: 'foreign' }> =>
          command.name === 'foreign' && command.foreign.columns.length === 1 && command.foreign.columns[0] === column.name,
      )
      let definition = this.columnDefinition(column)
      if (foreign) {
        definition = sql`${definition} ${this.referencesClause(foreign.foreign)}`
        handled.add(foreign)
      }
      return sql`alter table ${sql.id(blueprint.table)} add column ${definition}`
    })
  }

  protected override compileCommand(blueprint: Blueprint, command: BlueprintCommand): Sql[] {
    const unsupported: Partial<Record<BlueprintCommand['name'], string>> = {
      primary: 'adding a primary key to an existing table',
      foreign: 'adding a foreign key to an existing column',
      dropPrimary: 'dropping a primary key',
      dropForeign: 'dropping a foreign key',
    }
    const action = unsupported[command.name]
    if (action) throw new LogicError(`SQLite doesn't support ${action}. Recreate the table instead.`)
    return super.compileCommand(blueprint, command)
  }

  protected override compileUnique(blueprint: Blueprint, index: string, columns: string[]): Sql {
    return sql`create unique index ${sql.id(index)} on ${sql.id(blueprint.table)} (${columnList(columns)})`
  }

  protected override compileDropUnique(_blueprint: Blueprint, index: string): Sql {
    return sql`drop index ${sql.id(index)}`
  }

  protected type(column: ColumnDefinition): Sql {
    const { type } = column.attributes
    switch (type) {
      case 'bigInteger': case 'integer': case 'mediumInteger': case 'smallInteger': case 'tinyInteger':
        return sql.raw('integer')
      case 'string': case 'char': case 'uuid': case 'ulid':
        return sql.raw('varchar')
      case 'text': case 'mediumText': case 'longText': case 'json': case 'jsonb':
        return sql.raw('text')
      case 'boolean':
        return sql.raw('tinyint(1)')
      case 'date':
        return sql.raw('date')
      case 'dateTime': case 'timestamp':
        return sql.raw('datetime')
      case 'time':
        return sql.raw('time')
      case 'decimal':
        return sql.raw('numeric')
      case 'float':
        return sql.raw('float')
      case 'double':
        return sql.raw('double')
      case 'binary':
        return sql.raw('blob')
      case 'enum':
        return this.enumCheck(column, 'varchar')
    }
  }

  protected modifiers(column: ColumnDefinition): Sql[] {
    const increment = column.attributes.autoIncrement ? sql.raw(' primary key autoincrement') : undefined
    return present([increment, column.attributes.nullable ? undefined : sql.raw(' not null'), this.default(column)])
  }

  compileTables(): Sql {
    return sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`
  }

  compileColumns(table: string): Sql {
    return sql`select name, type, "notnull", dflt_value, pk, (select sql from sqlite_master where type = 'table' and name = ${table}) as table_sql from pragma_table_info(${table}) order by cid`
  }

  normalizeColumns(rows: Array<Record<string, unknown>>): ColumnInfo[] {
    return rows.map((row) => {
      const type = String(row.type).toLowerCase()
      const autoIncrement = Number(row.pk) === 1 && type === 'integer' && /autoincrement/i.test(String(row.table_sql ?? ''))
      return {
        name: String(row.name),
        type_name: type.replace(/\(.*$/, '').trim(),
        type,
        nullable: Number(row.notnull) === 0 && !autoIncrement,
        default: row.dflt_value === null || row.dflt_value === undefined ? null : String(row.dflt_value),
        auto_increment: autoIncrement,
      }
    })
  }

  compileEnableForeignKeyConstraints(): Sql {
    return sql.raw('PRAGMA foreign_keys = ON')
  }

  compileDisableForeignKeyConstraints(): Sql {
    return sql.raw('PRAGMA foreign_keys = OFF')
  }
}

export class PostgresSchemaGrammar extends SchemaGrammar {
  readonly driver = 'pgsql' as const

  protected override compileComments(blueprint: Blueprint): Sql[] {
    return blueprint.columns
      .filter((column) => column.attributes.comment !== undefined)
      .map((column) => sql`comment on column ${sql.id(blueprint.table, column.name)} is ${sql.lit(column.attributes.comment!)}`)
  }

  protected type(column: ColumnDefinition): Sql {
    const { type, autoIncrement, length, total, places, precision } = column.attributes
    switch (type) {
      case 'bigInteger':
        return sql.raw(autoIncrement ? 'bigserial' : 'bigint')
      case 'integer': case 'mediumInteger':
        return sql.raw(autoIncrement ? 'serial' : 'integer')
      case 'smallInteger': case 'tinyInteger':
        return sql.raw(autoIncrement ? 'smallserial' : 'smallint')
      case 'string':
        return sql.raw(`varchar(${length ?? 255})`)
      case 'char':
        return sql.raw(`char(${length ?? 255})`)
      case 'text': case 'mediumText': case 'longText':
        return sql.raw('text')
      case 'boolean':
        return sql.raw('boolean')
      case 'date':
        return sql.raw('date')
      case 'dateTime': case 'timestamp':
        return sql.raw(`timestamp(${precision ?? 0}) without time zone`)
      case 'time':
        return sql.raw(`time(${precision ?? 0}) without time zone`)
      case 'decimal':
        return sql.raw(`decimal(${total ?? 8}, ${places ?? 2})`)
      case 'float':
        return sql.raw(precision ? `float(${precision})` : 'real')
      case 'double':
        return sql.raw('double precision')
      case 'json':
        return sql.raw('json')
      case 'jsonb':
        return sql.raw('jsonb')
      case 'uuid':
        return sql.raw('uuid')
      case 'ulid':
        return sql.raw('char(26)')
      case 'binary':
        return sql.raw('bytea')
      case 'enum':
        return this.enumCheck(column, 'varchar(255)')
    }
  }

  protected modifiers(column: ColumnDefinition): Sql[] {
    return present([this.nullable(column), this.default(column), column.attributes.autoIncrement ? sql.raw(' primary key') : undefined])
  }

  compileTables(): Sql {
    return sql`select tablename as name from pg_tables where schemaname = current_schema() order by tablename`
  }

  compileColumns(table: string): Sql {
    return sql`select a.attname as name, t.typname as type_name, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as nullable, pg_get_expr(d.adbin, d.adrelid) as ${sql.id('default')}
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where c.relname = ${table} and n.nspname = current_schema() and a.attnum > 0 and not a.attisdropped
      order by a.attnum`
  }

  normalizeColumns(rows: Array<Record<string, unknown>>): ColumnInfo[] {
    return rows.map((row) => {
      const defaultValue = row.default === null || row.default === undefined ? null : String(row.default)
      return {
        name: String(row.name),
        type_name: String(row.type_name).toLowerCase(),
        type: String(row.type).toLowerCase(),
        nullable: row.nullable === true,
        default: defaultValue,
        auto_increment: defaultValue !== null && defaultValue.startsWith('nextval('),
      }
    })
  }

  compileEnableForeignKeyConstraints(): Sql {
    return sql.raw('SET CONSTRAINTS ALL IMMEDIATE')
  }

  compileDisableForeignKeyConstraints(): Sql {
    return sql.raw('SET CONSTRAINTS ALL DEFERRED')
  }
}

export class MySqlSchemaGrammar extends SchemaGrammar {
  readonly driver = 'mysql' as const

  protected override compileCreate(blueprint: Blueprint, commands: BlueprintCommand[], handled: Set<BlueprintCommand>): Sql {
    const charset = this.config.charset ?? 'utf8mb4'
    const collation = this.config.collation ?? 'utf8mb4_unicode_ci'
    return sql`${super.compileCreate(blueprint, commands, handled)} default character set ${sql.raw(charset.replace(/[^\w]/g, ''))} collate ${sql.lit(collation)}`
  }

  protected override compileAdd(blueprint: Blueprint): Sql[] {
    return blueprint.columns.map((column) => sql`alter table ${sql.id(blueprint.table)} add ${this.columnDefinition(column)}`)
  }

  protected override compileUnique(blueprint: Blueprint, index: string, columns: string[]): Sql {
    return sql`alter table ${sql.id(blueprint.table)} add unique ${sql.id(index)}(${columnList(columns)})`
  }

  protected override compileIndex(blueprint: Blueprint, index: string, columns: string[]): Sql {
    return sql`alter table ${sql.id(blueprint.table)} add index ${sql.id(index)}(${columnList(columns)})`
  }

  protected override compileDropPrimary(blueprint: Blueprint): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop primary key`
  }

  protected override compileDropUnique(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop index ${sql.id(index)}`
  }

  protected override compileDropIndex(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop index ${sql.id(index)}`
  }

  protected override compileDropForeign(blueprint: Blueprint, index: string): Sql {
    return sql`alter table ${sql.id(blueprint.table)} drop foreign key ${sql.id(index)}`
  }

  protected type(column: ColumnDefinition): Sql {
    const { type, length, total, places, precision, allowed } = column.attributes
    switch (type) {
      case 'bigInteger':
        return sql.raw('bigint')
      case 'integer':
        return sql.raw('int')
      case 'mediumInteger':
        return sql.raw('mediumint')
      case 'smallInteger':
        return sql.raw('smallint')
      case 'tinyInteger':
        return sql.raw('tinyint')
      case 'string':
        return sql.raw(`varchar(${length ?? 255})`)
      case 'char':
        return sql.raw(`char(${length ?? 255})`)
      case 'text':
        return sql.raw('text')
      case 'mediumText':
        return sql.raw('mediumtext')
      case 'longText':
        return sql.raw('longtext')
      case 'boolean':
        return sql.raw('tinyint(1)')
      case 'date':
        return sql.raw('date')
      case 'dateTime':
        return sql.raw(precision ? `datetime(${precision})` : 'datetime')
      case 'timestamp':
        return sql.raw(precision ? `timestamp(${precision})` : 'timestamp')
      case 'time':
        return sql.raw(precision ? `time(${precision})` : 'time')
      case 'decimal':
        return sql.raw(`decimal(${total ?? 8}, ${places ?? 2})`)
      case 'float':
        return sql.raw(precision ? `float(${precision})` : 'float')
      case 'double':
        return sql.raw('double')
      case 'json': case 'jsonb':
        return sql.raw('json')
      case 'uuid':
        return sql.raw('char(36)')
      case 'ulid':
        return sql.raw('char(26)')
      case 'binary':
        return sql.raw('blob')
      case 'enum':
        return sql`enum(${join((allowed ?? []).map((value) => sql.lit(value)))})`
    }
  }

  protected modifiers(column: ColumnDefinition): Sql[] {
    const { unsigned, autoIncrement, onUpdate, comment, after, first } = column.attributes
    return present([
      unsigned ? sql.raw(' unsigned') : undefined,
      this.nullable(column),
      this.default(column),
      onUpdate ? sql` on update ${this.defaultValue(onUpdate)}` : undefined,
      autoIncrement ? sql.raw(' auto_increment primary key') : undefined,
      comment === undefined ? undefined : sql` comment ${sql.lit(comment)}`,
      after === undefined ? undefined : sql` after ${sql.id(after)}`,
      first ? sql.raw(' first') : undefined,
    ])
  }

  compileTables(): Sql {
    return sql`select table_name as name from information_schema.tables where table_schema = database() and table_type = 'BASE TABLE' order by table_name`
  }

  compileColumns(table: string): Sql {
    return sql`select column_name as name, data_type as type_name, column_type as type, is_nullable = 'YES' as nullable, column_default as ${sql.id('default')}, extra like '%auto_increment%' as auto_increment
      from information_schema.columns where table_schema = database() and table_name = ${table} order by ordinal_position`
  }

  normalizeColumns(rows: Array<Record<string, unknown>>): ColumnInfo[] {
    return rows.map((row) => ({
      name: String(row.name),
      type_name: String(row.type_name).toLowerCase(),
      type: String(row.type).toLowerCase(),
      nullable: Number(row.nullable) === 1,
      default: row.default === null || row.default === undefined ? null : String(row.default),
      auto_increment: Number(row.auto_increment) === 1,
    }))
  }

  compileEnableForeignKeyConstraints(): Sql {
    return sql.raw('SET FOREIGN_KEY_CHECKS=1')
  }

  compileDisableForeignKeyConstraints(): Sql {
    return sql.raw('SET FOREIGN_KEY_CHECKS=0')
  }
}
