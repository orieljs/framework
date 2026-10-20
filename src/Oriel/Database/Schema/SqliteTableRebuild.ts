import { sql, type RawBuilder } from 'kysely'
import type { Connection } from '../Connection'
import { LogicError } from '../errors'
import { ForeignKeyDefinition, type ReferentialAction } from './ForeignKeyDefinition'
import type { ForeignKeyInfo, SqliteSchemaGrammar, TableRebuild } from './Grammar'

type Sql = RawBuilder<unknown>

/** A row of pragma_table_xinfo. */
interface LiveColumn {
  name: string
  type: string
  notnull: number
  dflt_value: string | null
  pk: number
  hidden: number
}

const QUOTES: Record<string, string> = { "'": "'", '"': '"', '`': '`', '[': ']' }
const lower = (value: string): string => value.toLowerCase()
const join = (parts: Sql[], separator = ', '): Sql => sql.join(parts, sql.raw(separator))
const columnList = (columns: readonly string[]): Sql => join(columns.map((column) => sql.id(column)))
const sameColumns = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((column, i) => lower(column) === lower(b[i]!))

/** The text with quoted strings, quoted identifiers and comments blanked out (same length), so it can be searched. */
function mask(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    const closer = QUOTES[char]
    let end = -1
    if (closer !== undefined) {
      end = i + 1
      while (end < text.length && !(text[end] === closer && (closer === ']' || text[end + 1] !== closer))) end += text[end] === closer ? 2 : 1
    } else if (char === '-' && text[i + 1] === '-') {
      end = text.indexOf('\n', i)
      if (end === -1) end = text.length - 1
    } else if (char === '/' && text[i + 1] === '*') {
      end = text.indexOf('*/', i + 2)
      end = end === -1 ? text.length - 1 : end + 1
    }
    if (end === -1) {
      out += char
      continue
    }
    out += ' '.repeat(Math.min(end, text.length - 1) - i + 1)
    i = end
  }
  return out
}

/** The index just past the parenthesis that closes the one at `open` (in masked text). */
function closingParen(masked: string, open: number): number {
  let depth = 0
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === '(') depth++
    else if (masked[i] === ')' && --depth === 0) return i + 1
  }
  return masked.length
}

/** The definitions inside a `create table` statement (top-level, comma-separated) and what follows its closing paren. */
export function splitCreateTable(statement: string): { definitions: string[]; options: string } {
  const masked = mask(statement)
  const open = masked.indexOf('(')
  if (open === -1) return { definitions: [], options: '' }
  const close = closingParen(masked, open) - 1
  const definitions: string[] = []
  let depth = 0
  let start = open + 1
  for (let i = open + 1; i < close; i++) {
    if (masked[i] === '(') depth++
    else if (masked[i] === ')') depth--
    else if (masked[i] === ',' && depth === 0) {
      definitions.push(statement.slice(start, i).trim())
      start = i + 1
    }
  }
  definitions.push(statement.slice(start, close).trim())
  return { definitions: definitions.filter((definition) => definition !== ''), options: statement.slice(close + 1) }
}

/** The column a definition declares (unquoted), or undefined for a table constraint. */
function definedColumn(definition: string): string | undefined {
  const closer = QUOTES[definition[0] ?? '']
  if (closer !== undefined) {
    const end = definition.indexOf(closer, 1)
    return definition.slice(1, end === -1 ? undefined : end).replaceAll(`${closer}${closer}`, closer)
  }
  if (/^(constraint|primary|unique|check|foreign)\b/i.test(definition)) return undefined
  return /^[^\s(]+/.exec(definition)?.[0]
}

/** What a column definition carries that pragma_table_info doesn't report: check constraints, a collation, autoincrement. */
function columnClauses(definition: string): { checks: string[]; collation: string | undefined; autoincrement: boolean } {
  const masked = mask(definition)
  const checks: string[] = []
  for (const match of masked.matchAll(/\bcheck\s*\(/gi)) {
    const open = match.index + match[0].length - 1
    checks.push(definition.slice(open, closingParen(masked, open)))
  }
  const collate = /\bcollate\s+/i.exec(masked)
  let collation: string | undefined
  if (collate) {
    const rest = definition.slice(collate.index + collate[0].length)
    const closer = QUOTES[rest[0] ?? '']
    collation = closer === undefined ? /^\w+/.exec(rest)?.[0] : rest.slice(0, rest.indexOf(closer, 1) + 1)
  }
  return { checks, collation, autoincrement: /\bautoincrement\b/i.test(masked) }
}

/** A table-level check constraint (`check (…)` or `constraint name check (…)`), kept as written. */
const isTableCheck = (definition: string): boolean => /^(constraint\s+\S+\s+)?check\b/i.test(mask(definition))

/**
 * A column as a rebuilt table declares it: the live type, not null and default, plus its parsed clauses. The default is
 * wrapped in parentheses: pragma_table_xinfo reports `default (datetime('now'))` as `datetime('now')`.
 */
function renderColumn(column: LiveColumn, definition: string | undefined, autoincrement: boolean): Sql {
  const clauses = definition === undefined ? { checks: [], collation: undefined } : columnClauses(definition)
  const parts: Sql[] = [sql.id(column.name)]
  if (column.type) parts.push(sql.raw(` ${column.type}`))
  if (autoincrement) parts.push(sql.raw(' primary key autoincrement'))
  if (Number(column.notnull) === 1) parts.push(sql.raw(' not null'))
  if (column.dflt_value !== null && column.dflt_value !== undefined) parts.push(sql.raw(` default (${column.dflt_value})`))
  if (clauses.collation) parts.push(sql.raw(` collate ${clauses.collation}`))
  for (const check of clauses.checks) parts.push(sql.raw(` check ${check}`))
  return join(parts, '')
}

/** A foreign key read back from pragma_foreign_key_list, as a definition the grammar can write again. */
function foreignKeyDefinition(key: ForeignKeyInfo): ForeignKeyDefinition {
  const definition = new ForeignKeyDefinition(key.columns, '').references(key.foreign_columns).on(key.foreign_table)
  if (key.on_delete !== 'no action') definition.onDelete(key.on_delete as ReferentialAction)
  if (key.on_update !== 'no action') definition.onUpdate(key.on_update as ReferentialAction)
  return definition
}

/** Whether SQLite enforces foreign keys on this connection (PRAGMA foreign_keys). */
export async function sqliteForeignKeysEnabled(db: Connection): Promise<boolean> {
  const rows = await db.select<{ foreign_keys: number }>('PRAGMA foreign_keys')
  return Number(rows[0]?.foreign_keys) === 1
}

/**
 * Throws when rows break a foreign key (SQLite's foreign_key_check), of one table or of the whole database; a hint, if
 * given, follows the message.
 */
export async function assertSqliteForeignKeys(db: Connection, table?: string, hint?: string): Promise<void> {
  const statement = table === undefined ? sql.raw('PRAGMA foreign_key_check') : sql`PRAGMA foreign_key_check(${sql.id(table)})`
  const rows = (await db.execute<{ table: string; rowid: number | null; parent: string }>(statement)).rows
  if (!rows.length) return
  const shown = rows.slice(0, 5).map((row) => `[${row.table}] row ${row.rowid ?? '?'} points at no row of [${row.parent}]`)
  const more = rows.length > 5 ? `; and ${rows.length - 5} more` : ''
  throw new LogicError(`Foreign key check failed: ${shown.join('; ')}${more}.${hint === undefined ? '' : ` ${hint}`}`)
}

/** The tables whose foreign keys point at `table` (itself included). */
async function referencingTables(db: Connection, table: string): Promise<string[]> {
  const rows = await db.select<{ name: string }>(
    `select m.name as name from sqlite_master m, pragma_foreign_key_list(m.name) f where m.type = 'table' and lower(f."table") = lower(?) group by m.name order by m.name`,
    [table],
  )
  return rows.map((row) => row.name)
}

/**
 * Rebuilds a SQLite table with changed keys or columns (Laravel 11+'s compileAlter): a new table from the live
 * definition, the step's changed columns and its commands, the rows copied, the old table dropped, the new one
 * renamed, then its indexes, unique constraints, triggers and auto-increment sequence restored. Afterwards the table
 * and every table that references it are checked: rows that break a foreign key, or a key that no longer matches the
 * referenced columns, throw, and the rebuild is rolled back.
 *
 * Dropping a table while SQLite enforces foreign keys runs the ON DELETE actions of every table that references it, and
 * SQLite ignores `PRAGMA foreign_keys` inside a transaction. So outside a transaction the rebuild turns foreign keys off
 * around itself; inside one (foreign keys on) it refuses a table that another table, or itself, references.
 */
export async function rebuildSqliteTable(db: Connection, grammar: SqliteSchemaGrammar, step: TableRebuild): Promise<void> {
  const enabled = await sqliteForeignKeysEnabled(db)
  if (enabled && db.transactionLevel() === 0) {
    await db.statement('PRAGMA foreign_keys = OFF')
    try {
      await db.transaction(() => rebuild(db, grammar, step))
    } finally {
      await db.statement('PRAGMA foreign_keys = ON')
    }
    return
  }
  if (enabled) {
    const referencing = await referencingTables(db, step.table)
    if (referencing.length) {
      const names = referencing.map((name) => `[${name}]`).join(', ')
      throw new LogicError(
        `SQLite can't rebuild [${step.table}] inside a transaction while foreign keys are on: ${names} ${referencing.length === 1 ? 'references' : 'reference'} it, ` +
          'and dropping the old table would run their ON DELETE actions. Run the change outside the transaction, or with foreign keys off ' +
          '(the migrator turns them off around a migration that runs in a transaction).',
      )
    }
  }
  await db.transaction(() => rebuild(db, grammar, step))
}

async function rebuild(db: Connection, grammar: SqliteSchemaGrammar, step: TableRebuild): Promise<void> {
  const { table } = step
  const [master] = await db.select<{ sql: string }>("select sql from sqlite_master where type = 'table' and name = ?", [table])
  if (!master) throw new LogicError(`Table [${table}] doesn't exist.`)
  const columns = await db.select<LiveColumn>('select name, type, "notnull", dflt_value, pk, hidden from pragma_table_xinfo(?) order by cid', [table])
  if (columns.some((column) => Number(column.hidden) !== 0)) {
    throw new LogicError(`SQLite can't rebuild [${table}]: it has generated or hidden columns.`)
  }
  const { definitions, options } = splitCreateTable(master.sql)
  const declared = new Map<string, string>()
  for (const definition of definitions) {
    const name = definedColumn(definition)
    if (name !== undefined) declared.set(lower(name), definition)
  }
  const keyColumns = columns.filter((column) => Number(column.pk) > 0).sort((a, b) => Number(a.pk) - Number(b.pk))
  let autoincrement = keyColumns.length === 1 && columnClauses(declared.get(lower(keyColumns[0]!.name)) ?? '').autoincrement
    ? keyColumns[0]!.name
    : undefined
  let primary = keyColumns.map((column) => column.name)
  const foreign = grammar.normalizeForeignKeys((await db.execute<Record<string, unknown>>(grammar.compileForeignKeys(table))).rows).map(foreignKeyDefinition)

  for (const change of step.changes) {
    if (!columns.some((column) => lower(column.name) === lower(change.name))) throw new LogicError(`[${table}] has no column [${change.name}] to change.`)
    if (change.attributes.autoIncrement) {
      autoincrement = change.name
      primary = [change.name]
    } else if (autoincrement !== undefined && lower(autoincrement) === lower(change.name)) {
      autoincrement = undefined
    }
  }
  const changes = new Map(step.changes.map((change) => [lower(change.name), change]))

  for (const command of step.commands) {
    if (command.name === 'primary') {
      if (autoincrement !== undefined) {
        throw new LogicError(`[${table}] already has an auto-increment primary key [${autoincrement}]: drop it first with dropPrimary().`)
      }
      primary = [...command.columns]
    } else if (command.name === 'dropPrimary') {
      primary = []
      autoincrement = undefined
    } else if (command.name === 'foreign') {
      foreign.push(command.foreign)
    } else if (command.name === 'dropForeign') {
      const columnsOf = command.columns ?? []
      const index = foreign.findIndex((key) => sameColumns(key.columns, columnsOf))
      if (index === -1) throw new LogicError(`[${table}] has no foreign key on [${columnsOf.join(', ')}].`)
      foreign.splice(index, 1)
    }
  }

  const parts = columns.map((column) => {
    const change = changes.get(lower(column.name))
    return change ? grammar.columnDefinition(change) : renderColumn(column, declared.get(lower(column.name)), column.name === autoincrement)
  })
  if (autoincrement === undefined && primary.length) parts.push(sql`primary key (${columnList(primary)})`)
  for (const key of foreign) parts.push(grammar.compileForeignKeyConstraint(key))
  for (const definition of definitions) if (isTableCheck(definition)) parts.push(sql.raw(definition))

  const indexes = await db.select<{ sql: string }>("select sql from sqlite_master where type = 'index' and tbl_name = ? and sql is not null", [table])
  const uniques = await db.select<{ columns: string }>(
    "select group_concat(col) as columns from (select il.name as name, ii.name as col from pragma_index_list(?) il, pragma_index_info(il.name) ii where il.origin = 'u' order by il.seq, ii.seqno) group by name",
    [table],
  )
  const triggers = await db.select<{ sql: string }>("select sql from sqlite_master where type = 'trigger' and tbl_name = ?", [table])
  const hasSequence = (await db.select("select name from sqlite_master where type = 'table' and name = 'sqlite_sequence'")).length > 0
  const sequence = hasSequence ? (await db.select<{ seq: number }>('select seq from sqlite_sequence where name = ?', [table]))[0]?.seq : undefined

  const temp = `__temp__${table}`
  const names = columns.map((column) => sql.id(column.name))
  const statements: Sql[] = [
    sql`create table ${sql.id(temp)} (${join(parts)})${sql.raw(options)}`,
    sql`insert into ${sql.id(temp)} (${join(names)}) select ${join(names)} from ${sql.id(table)}`,
    sql`drop table ${sql.id(table)}`,
    sql`alter table ${sql.id(temp)} rename to ${sql.id(table)}`,
    ...indexes.map((index) => sql.raw(index.sql)),
    ...uniques.map(({ columns: list }) => {
      const unique = list.split(',')
      return sql`create unique index ${sql.id(`${table}_${unique.join('_')}_unique`.toLowerCase())} on ${sql.id(table)} (${columnList(unique)})`
    }),
    ...triggers.map((trigger) => sql.raw(trigger.sql)),
  ]
  for (const statement of statements) await db.execute(statement)
  if (autoincrement !== undefined && sequence !== undefined) await restoreSequence(db, table, Number(sequence))
  await assertSqliteForeignKeys(db, table)
  for (const child of await referencingTables(db, table)) if (lower(child) !== lower(table)) await assertSqliteForeignKeys(db, child)
}

/** Keeps the auto-increment high-water mark: ids of deleted rows are never reused, as before the rebuild. */
async function restoreSequence(db: Connection, table: string, sequence: number): Promise<void> {
  const [current] = await db.select<{ seq: number }>('select seq from sqlite_sequence where name = ?', [table])
  if (!current) await db.statement('insert into sqlite_sequence (name, seq) values (?, ?)', [table, sequence])
  else if (Number(current.seq) < sequence) await db.statement('update sqlite_sequence set seq = ? where name = ?', [sequence, table])
}
