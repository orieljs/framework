import { sql, type RawBuilder } from 'kysely'
import type { DriverName, Row } from '@orieljs/contracts'
import { LogicError } from '../errors'
import { Expression, rawWithBindings } from './Expression'
import { prepareValue } from './values'
import { GROUP_ROW, type Builder, type Having, type JoinClause, type Where } from './Builder'

type Sql = RawBuilder<unknown>

/** The operators accepted by where()/having(). Anything else is rejected: operators are written into the SQL. */
export const OPERATORS = new Set(['=', '<', '>', '<=', '>=', '<>', '!=', 'like', 'not like', 'ilike', 'not ilike'])

const EMPTY: Sql = sql.raw('')
const isSqlFragment = (value: unknown): value is Sql =>
  typeof value === 'object' && value !== null && typeof (value as Partial<Sql>).toOperationNode === 'function'
const join = (parts: Sql[], separator = ', '): Sql => sql.join(parts, sql.raw(separator))
/** Joins non-empty clauses with single spaces. */
const clauses = (parts: Array<Sql | undefined>): Sql => join(parts.filter((part): part is Sql => part !== undefined), ' ')

/**
 * A like pattern as a SQLite glob pattern (Laravel's SQLiteGrammar::prepareWhereLikeBinding): a literal * or ? is
 * bracketed first, then % becomes * and _ becomes ?.
 */
function likeToGlob(pattern: string): string {
  return pattern.replaceAll('*', '[*]').replaceAll('?', '[?]').replaceAll('%', '*').replaceAll('_', '?')
}

/** SQLite's strftime() format for each date part (Laravel's SQLiteGrammar). */
const SQLITE_DATE_FORMATS = { date: '%Y-%m-%d', time: '%H:%M:%S', day: '%d', month: '%m', year: '%Y' } as const

/**
 * Compiles a query builder's state into a Kysely `sql` template for one driver, like Laravel's Query\Grammars.
 * Identifiers go through sql.id() (quoted per dialect); values are always bound parameters.
 */
export class Grammar {
  constructor(readonly driver: DriverName) {}

  /** 'users.name' → "users"."name", 'users.*' → "users".*, 'name as n' → "name" as "n". Expressions pass through raw. */
  wrap(value: string | Expression): Sql {
    if (value instanceof Expression) return rawWithBindings(value.value, value.bindings.map((v) => this.prepare(v)))
    const alias = /\s+as\s+/i.exec(value)
    if (alias) {
      const left = value.slice(0, alias.index)
      const right = value.slice(alias.index + alias[0].length)
      return sql`${this.wrap(left)} as ${sql.id(right.trim())}`
    }
    return join(
      value.split('.').map((segment) => (segment === '*' ? sql.raw('*') : sql.id(segment))),
      '.',
    )
  }

  wrapTable(table: string | Expression): Sql {
    return this.wrap(table)
  }

  prepare(value: unknown): unknown {
    return prepareValue(value, this.driver)
  }

  /** A bound value, the raw SQL of an Expression, or a Kysely sql fragment as-is. */
  parameter(value: unknown): Sql {
    if (value instanceof Expression) return this.wrap(value)
    if (isSqlFragment(value)) return value
    return sql`${this.prepare(value)}`
  }

  operator(operator: string): string {
    const normalized = operator.toLowerCase()
    if (!OPERATORS.has(normalized)) throw new LogicError(`Illegal operator [${operator}].`)
    if (this.driver !== 'pgsql' && normalized.endsWith('ilike')) return normalized.replace('ilike', 'like')
    return normalized
  }

  columnize(columns: ReadonlyArray<string | Expression>): Sql {
    return join(columns.map((column) => this.wrap(column)))
  }

  compileSelect(query: Builder<unknown>, extraColumn?: Sql): Sql {
    if (query.groupLimit && extraColumn === undefined) return this.compileGroupLimit(query)
    const list = query.columns.length
      ? query.columns.map((column) => (typeof column === 'object' && 'query' in column
        ? sql`${sql.raw(column.exists ? 'exists ' : '')}(${this.compileSelect(column.query)}) as ${sql.id(column.as)}`
        : this.wrap(column)))
      : [sql.raw('*')]
    const columns = join(extraColumn ? [...list, extraColumn] : list)
    return clauses([query.distinctRows ? sql`select distinct ${columns}` : sql`select ${columns}`, this.compileComponents(query)])
  }

  /**
   * Laravel 11's compileGroupLimit(): the query numbers its rows per `column` in its own order, and an outer query keeps
   * those inside the limit and offset, in row-number order. SQLite 3.25+, MySQL 8 and PostgreSQL have window functions.
   */
  compileGroupLimit(query: Builder<unknown>): Sql {
    const { column, limit, offset } = query.groupLimit!
    const inner = query.clone()
    inner.groupLimit = undefined
    inner.orders = []
    const order = this.compileOrders(query)
    const over = order ? sql`partition by ${this.wrap(column)} ${order}` : sql`partition by ${this.wrap(column)}`
    const row = sql.id(GROUP_ROW)
    const kept: Sql[] = []
    if (offset !== undefined && offset > 0) kept.push(sql`${row} > ${sql.lit(offset)}`)
    if (limit !== undefined) kept.push(sql`${row} <= ${sql.lit((offset ?? 0) + limit)}`)
    return clauses([
      sql`select * from (${this.compileSelect(inner, sql`row_number() over (${over}) as ${row}`)}) as ${sql.id('oriel_table')}`,
      kept.length ? sql`where ${join(kept, ' and ')}` : undefined,
      sql`order by ${row}`,
    ])
  }

  /** Everything after the select list: from, joins, where, group by, having, order by, limit/offset, lock. */
  compileComponents(query: Builder<unknown>): Sql {
    return clauses([
      query.fromTable === undefined ? undefined : sql`from ${this.wrapTable(query.fromTable)}`,
      ...query.joins.map((joinClause) => this.compileJoin(joinClause)),
      this.compileWheres(query.wheres, 'where'),
      query.groups.length ? sql`group by ${this.columnize(query.groups)}` : undefined,
      this.compileHavings(query.havings),
      this.compileOrders(query),
      this.compileLimitOffset(query.limitValue, query.offsetValue),
      this.compileLock(query.lockMode),
    ])
  }

  compileOrders(query: Builder<unknown>): Sql | undefined {
    if (!query.orders.length) return undefined
    return sql`order by ${join(query.orders.map((order) => ('raw' in order ? this.wrap(order.raw) : sql`${this.wrap(order.column)} ${sql.raw(order.direction)}`)))}`
  }

  compileWheres(wheres: readonly Where[], keyword?: 'where' | 'on'): Sql | undefined {
    if (!wheres.length) return undefined
    const body = join(wheres.map((where, i) => (i === 0 ? this.compileWhere(where) : sql`${sql.raw(where.boolean)} ${this.compileWhere(where)}`)), ' ')
    return keyword ? sql`${sql.raw(keyword)} ${body}` : body
  }

  compileWhere(where: Where): Sql {
    switch (where.type) {
      case 'basic': {
        const column = typeof where.column === 'object' && !(where.column instanceof Expression)
          ? sql`(${this.compileSelect(where.column)})`
          : this.wrap(where.column)
        const operator = this.operator(where.operator)
        // As Laravel's PostgresGrammar: a like comparison reads the column as text, so it works on numbers and dates too.
        if (this.driver === 'pgsql' && /like/i.test(operator)) return sql`${column}::text ${sql.raw(operator)} ${this.parameter(where.value)}`
        return sql`${column} ${sql.raw(operator)} ${this.parameter(where.value)}`
      }
      case 'in': {
        const keyword = sql.raw(where.not ? 'not in' : 'in')
        if (!Array.isArray(where.values)) return sql`${this.wrap(where.column)} ${keyword} (${this.compileSelect(where.values as Builder<unknown>)})`
        if (where.values.length === 0) return sql.raw(where.not ? '1 = 1' : '0 = 1')
        return sql`${this.wrap(where.column)} ${keyword} (${join(where.values.map((value) => this.parameter(value)))})`
      }
      case 'null':
        return sql`${this.wrap(where.column)} ${sql.raw(where.not ? 'is not null' : 'is null')}`
      case 'like':
        return this.compileWhereLike(where)
      case 'between':
        return sql`${this.wrap(where.column)} ${sql.raw(where.not ? 'not between' : 'between')} ${this.parameter(where.values[0])} and ${this.parameter(where.values[1])}`
      case 'column':
        return sql`${this.wrap(where.first)} ${sql.raw(this.operator(where.operator))} ${this.wrap(where.second)}`
      case 'nested':
        return sql`${sql.raw(where.not ? 'not ' : '')}(${this.compileWheres(where.query.wheres) ?? EMPTY})`
      case 'exists':
        return sql`${sql.raw(where.not ? 'not exists' : 'exists')} (${this.compileSelect(where.query)})`
      case 'raw':
        return rawWithBindings(where.sql, where.bindings.map((value) => this.prepare(value)))
      case 'date':
        return this.compileWhereDate(where)
    }
  }

  /**
   * whereDate(), whereTime(), whereDay(), whereMonth() and whereYear() per driver, as Laravel 12's grammars: MySQL's
   * date()/time()/day()/month()/year(), Postgres' ::date, ::time and extract(), SQLite's strftime() compared as text.
   */
  compileWhereDate(where: Extract<Where, { type: 'date' }>): Sql {
    const column = this.wrap(where.column)
    const operator = sql.raw(this.operator(where.operator))
    const value = this.parameter(where.value)
    if (this.driver === 'sqlite') return sql`strftime(${sql.lit(SQLITE_DATE_FORMATS[where.part])}, ${column}) ${operator} cast(${value} as text)`
    if (this.driver === 'pgsql') {
      if (where.part === 'date' || where.part === 'time') return sql`${column}::${sql.raw(where.part)} ${operator} ${value}`
      return sql`extract(${sql.raw(where.part)} from ${column}) ${operator} ${value}`
    }
    return sql`${sql.raw(where.part)}(${column}) ${operator} ${value}`
  }

  /**
   * whereLike() per driver, as Laravel 12's grammars: Postgres compares the column as text with ilike (like when
   * case-sensitive); MySQL uses like (like binary); SQLite uses like, or glob with the pattern translated.
   */
  compileWhereLike(where: Extract<Where, { type: 'like' }>): Sql {
    const not = where.not ? 'not ' : ''
    const column = this.wrap(where.column)
    if (this.driver === 'pgsql') return sql`${column}::text ${sql.raw(`${not}${where.caseSensitive ? 'like' : 'ilike'}`)} ${this.parameter(where.value)}`
    if (this.driver === 'mysql') return sql`${column} ${sql.raw(`${not}${where.caseSensitive ? 'like binary' : 'like'}`)} ${this.parameter(where.value)}`
    if (where.caseSensitive) return sql`${column} ${sql.raw(`${not}glob`)} ${this.parameter(likeToGlob(where.value))}`
    return sql`${column} ${sql.raw(`${not}like`)} ${this.parameter(where.value)}`
  }

  compileJoin(joinClause: JoinClause): Sql {
    if (joinClause.joinType === 'cross') return sql`cross join ${this.wrapTable(joinClause.table)}`
    return sql`${sql.raw(joinClause.joinType)} join ${this.wrapTable(joinClause.table)} ${this.compileWheres(joinClause.wheres, 'on') ?? EMPTY}`
  }

  compileHavings(havings: readonly Having[]): Sql | undefined {
    if (!havings.length) return undefined
    const parts = havings.map((having, i) => {
      const body = 'raw' in having
        ? this.wrap(having.raw)
        : sql`${this.wrap(having.column)} ${sql.raw(this.operator(having.operator))} ${this.parameter(having.value)}`
      return i === 0 ? body : sql`${sql.raw(having.boolean)} ${body}`
    })
    return sql`having ${join(parts, ' ')}`
  }

  compileLimitOffset(limit: number | undefined, offset: number | undefined): Sql | undefined {
    if (limit === undefined && offset === undefined) return undefined
    const parts: Sql[] = []
    if (limit !== undefined) parts.push(sql`limit ${sql.lit(limit)}`)
    // SQLite and MySQL can't OFFSET without a LIMIT.
    else if (this.driver === 'sqlite') parts.push(sql.raw('limit -1'))
    else if (this.driver === 'mysql') parts.push(sql.raw('limit 18446744073709551615'))
    if (offset !== undefined) parts.push(sql`offset ${sql.lit(offset)}`)
    return join(parts, ' ')
  }

  compileLock(mode: 'update' | 'share' | undefined): Sql | undefined {
    if (mode === undefined || this.driver === 'sqlite') return undefined
    if (mode === 'update') return sql.raw('for update')
    return sql.raw(this.driver === 'pgsql' ? 'for share' : 'lock in share mode')
  }

  /**
   * `select count(*) as aggregate …`. Orders, limit and offset are dropped. Grouped or distinct queries, and those with a
   * `having` (which may name a selected alias, withCount()'s `comments_count`), are wrapped, keeping their columns.
   */
  compileAggregate(query: Builder<unknown>, fn: string, column: string | Expression): Sql {
    const inner = query.clone()
    inner.orders = []
    inner.limitValue = undefined
    inner.offsetValue = undefined
    inner.lockMode = undefined
    const target = column === '*' ? sql.raw('*') : this.wrap(column)
    if (inner.groups.length || inner.distinctRows || inner.havings.length) {
      if (fn === 'count') return sql`select count(*) as ${sql.id('aggregate')} from (${this.compileSelect(inner)}) as ${sql.id('temp_table')}`
      if (column instanceof Expression) {
        throw new LogicError(`${fn}() can't target a raw expression over a distinct or grouped query: select it as an aliased column instead.`)
      }
      if (!inner.columns.length) inner.columns = [column]
      const unqualified = column.split('.').pop()!.trim()
      return sql`select ${sql.raw(fn)}(${sql.id(unqualified)}) as ${sql.id('aggregate')} from (${this.compileSelect(inner)}) as ${sql.id('temp_table')}`
    }
    return sql`select ${sql.raw(fn)}(${target}) as ${sql.id('aggregate')} ${this.compileComponents(inner)}`
  }

  compileExists(query: Builder<unknown>): Sql {
    return sql`select exists(${this.compileSelect(query)}) as ${sql.id('exists')}`
  }

  compileInsert(query: Builder<unknown>, rows: readonly Row[]): Sql {
    if (rows.every((row) => !Object.keys(row).length)) {
      const table = this.wrapTable(query.requireTable())
      return this.driver === 'mysql' ? sql`insert into ${table} () values ()` : sql`insert into ${table} default values`
    }
    return sql`insert ${this.compileInsertBody(query, rows)}`
  }

  compileInsertOrIgnore(query: Builder<unknown>, rows: readonly Row[]): Sql {
    const body = this.compileInsertBody(query, rows)
    if (this.driver === 'mysql') return sql`insert ignore ${body}`
    if (this.driver === 'sqlite') return sql`insert or ignore ${body}`
    return sql`insert ${body} on conflict do nothing`
  }

  /** `into "table" ("a", "b") values (?, ?), (?, ?)`. Columns are the union of every row's keys; a missing key binds null. */
  compileInsertBody(query: Builder<unknown>, rows: readonly Row[]): Sql {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    const values = join(rows.map((row) => sql`(${join(columns.map((column) => this.parameter(row[column])))})`))
    return sql`into ${this.wrapTable(query.requireTable())} (${this.columnize(columns)}) values ${values}`
  }

  compileInsertGetId(query: Builder<unknown>, row: Row, keyName: string): Sql {
    const insert = this.compileInsert(query, [row])
    return this.driver === 'pgsql' ? sql`${insert} returning ${this.wrap(keyName)}` : insert
  }

  compileUpsert(query: Builder<unknown>, rows: readonly Row[], uniqueBy: readonly string[], update: readonly string[]): Sql {
    const insert = this.compileInsert(query, rows)
    if (this.driver === 'mysql') {
      const alias = 'laravel_upsert_alias'
      const sets = join(update.map((column) => sql`${this.wrap(column)} = ${sql.id(alias, column)}`))
      return sql`${insert} as ${sql.id(alias)} on duplicate key update ${sets}`
    }
    const sets = join(update.map((column) => sql`${this.wrap(column)} = ${sql.id('excluded', column)}`))
    return sql`${insert} on conflict (${this.columnize(uniqueBy)}) do update set ${sets}`
  }

  compileUpdate(query: Builder<unknown>, values: Row): Sql {
    this.assertSimpleMutation(query, 'update')
    const sets = join(Object.entries(values).map(([column, value]) => sql`${this.wrap(column.split('.').pop()!)} = ${this.parameter(value)}`))
    return clauses([
      sql`update ${this.wrapTable(query.requireTable())} set ${sets}`,
      this.compileWheres(query.wheres, 'where'),
      ...this.mysqlOrderAndLimit(query),
    ])
  }

  compileDelete(query: Builder<unknown>): Sql {
    this.assertSimpleMutation(query, 'delete')
    return clauses([
      sql`delete from ${this.wrapTable(query.requireTable())}`,
      this.compileWheres(query.wheres, 'where'),
      ...this.mysqlOrderAndLimit(query),
    ])
  }

  compileTruncate(query: Builder<unknown>): Sql[] {
    const table = this.wrapTable(query.requireTable())
    if (this.driver === 'pgsql') return [sql`truncate table ${table} restart identity cascade`]
    if (this.driver === 'mysql') return [sql`truncate table ${table}`]
    return [sql`delete from ${table}`]
  }

  compileRandom(): Expression {
    return new Expression(this.driver === 'mysql' ? 'RAND()' : 'random()')
  }

  private assertSimpleMutation(query: Builder<unknown>, action: string): void {
    if (query.joins.length || query.offsetValue !== undefined || (query.limitValue !== undefined && this.driver !== 'mysql')) {
      throw new LogicError(`${action}() with joins, offset or (except on MySQL) limit isn't supported. Select the keys first, then ${action} with whereIn().`)
    }
  }

  private mysqlOrderAndLimit(query: Builder<unknown>): Array<Sql | undefined> {
    if (this.driver !== 'mysql') return []
    return [
      this.compileOrders(query),
      query.limitValue === undefined ? undefined : sql`limit ${sql.lit(query.limitValue)}`,
    ]
  }
}
