import { Expression } from '../Query/Expression'

export type ColumnType =
  | 'bigInteger' | 'integer' | 'mediumInteger' | 'smallInteger' | 'tinyInteger'
  | 'string' | 'char' | 'text' | 'mediumText' | 'longText'
  | 'boolean' | 'date' | 'dateTime' | 'time' | 'timestamp'
  | 'decimal' | 'float' | 'double'
  | 'json' | 'jsonb' | 'uuid' | 'ulid' | 'binary' | 'enum'

/** Everything a column definition can carry. Grammars read these; the fluent methods set them. */
export interface ColumnAttributes {
  type: ColumnType
  name: string
  length?: number
  total?: number
  places?: number
  precision?: number
  allowed?: readonly string[]
  autoIncrement?: boolean
  unsigned?: boolean
  nullable?: boolean
  default?: unknown
  primary?: boolean
  unique?: boolean | string
  index?: boolean | string
  comment?: string
  after?: string
  first?: boolean
  onUpdate?: Expression
  /** Set by change(): the column exists and is redefined, not added. */
  change?: boolean
}

/** A column in a Blueprint, with Laravel's fluent modifiers: t.string('email').nullable().unique(). */
export class ColumnDefinition {
  constructor(readonly attributes: ColumnAttributes) {}

  get name(): string {
    return this.attributes.name
  }

  /** Allows NULL (the default is NOT NULL). */
  nullable(value = true): this {
    this.attributes.nullable = value
    return this
  }

  /** A default value. Strings, numbers and booleans are quoted as literals; DB.raw() passes through unescaped. */
  default(value: unknown): this {
    this.attributes.default = value
    return this
  }

  unsigned(): this {
    this.attributes.unsigned = true
    return this
  }

  autoIncrement(): this {
    this.attributes.autoIncrement = true
    return this
  }

  primary(value = true): this {
    this.attributes.primary = value
    return this
  }

  /** Adds a unique index on this column, optionally with a name. */
  unique(name?: string): this {
    this.attributes.unique = name ?? true
    return this
  }

  /** Adds a plain index on this column, optionally with a name. */
  index(name?: string): this {
    this.attributes.index = name ?? true
    return this
  }

  /** Column comment (MySQL and Postgres; ignored on SQLite). */
  comment(text: string): this {
    this.attributes.comment = text
    return this
  }

  /** MySQL only: place the column after another one. Ignored elsewhere. */
  after(column: string): this {
    this.attributes.after = column
    return this
  }

  /** MySQL only: place the column first. Ignored elsewhere. */
  first(): this {
    this.attributes.first = true
    return this
  }

  /** default CURRENT_TIMESTAMP. */
  useCurrent(): this {
    this.attributes.default = new Expression('CURRENT_TIMESTAMP')
    return this
  }

  /**
   * Redefines an existing column (Laravel's change()): t.string('title', 500).nullable().change(). As in Laravel 11+,
   * the column becomes exactly this definition: a modifier it had and that isn't given again (nullable, default,
   * comment, …) is dropped. On SQLite the table is rebuilt.
   */
  change(): this {
    this.attributes.change = true
    return this
  }

  /** MySQL only: on update CURRENT_TIMESTAMP. */
  useCurrentOnUpdate(): this {
    this.attributes.onUpdate = new Expression('CURRENT_TIMESTAMP')
    return this
  }
}
