import { Str } from '@orieljs/support'
import { ColumnDefinition, type ColumnAttributes } from './ColumnDefinition'

export type ReferentialAction = 'cascade' | 'restrict' | 'set null' | 'no action' | 'set default'

/** t.foreign('user_id').references('id').on('users').cascadeOnDelete() */
export class ForeignKeyDefinition {
  referencedColumns: string[] = ['id']
  referencedTable: string | undefined
  deleteAction: ReferentialAction | undefined
  updateAction: ReferentialAction | undefined

  constructor(
    readonly columns: string[],
    public indexName: string,
  ) {}

  references(columns: string | string[]): this {
    this.referencedColumns = [columns].flat()
    return this
  }

  on(table: string): this {
    this.referencedTable = table
    return this
  }

  onDelete(action: ReferentialAction): this {
    this.deleteAction = action
    return this
  }

  onUpdate(action: ReferentialAction): this {
    this.updateAction = action
    return this
  }

  cascadeOnDelete(): this {
    return this.onDelete('cascade')
  }

  restrictOnDelete(): this {
    return this.onDelete('restrict')
  }

  nullOnDelete(): this {
    return this.onDelete('set null')
  }

  noActionOnDelete(): this {
    return this.onDelete('no action')
  }

  cascadeOnUpdate(): this {
    return this.onUpdate('cascade')
  }

  restrictOnUpdate(): this {
    return this.onUpdate('restrict')
  }

  nullOnUpdate(): this {
    return this.onUpdate('set null')
  }

  noActionOnUpdate(): this {
    return this.onUpdate('no action')
  }

  /** Overrides the constraint name (default: {table}_{columns}_foreign). */
  name(name: string): this {
    this.indexName = name
    return this
  }
}

/** foreignId('user_id').constrained(): the column plus, on demand, its foreign key. */
export class ForeignIdColumnDefinition extends ColumnDefinition {
  constructor(
    attributes: ColumnAttributes,
    private readonly addForeign: (column: string) => ForeignKeyDefinition,
  ) {
    super(attributes)
  }

  /**
   * A foreign key to `table` (default: the column name without `_id`, pluralized: user_id → users) on `column`.
   * Chain cascadeOnDelete() etc. on the returned definition.
   */
  constrained(table?: string, column = 'id', indexName?: string): ForeignKeyDefinition {
    const foreign = this.addForeign(this.name).references(column).on(table ?? Str.plural(this.name.replace(/_id$/, '')))
    if (indexName) foreign.name(indexName)
    return foreign
  }

  /** A foreign key on this column to `column`; chain on('table'). */
  references(column: string): ForeignKeyDefinition {
    return this.addForeign(this.name).references(column)
  }
}
