import { sql, type RawBuilder } from 'kysely'
import { LogicError } from '../errors'

/** A raw SQL fragment, never escaped: DB.raw('count(*) as total'). Use `?` placeholders for values. */
export class Expression {
  constructor(
    readonly value: string,
    readonly bindings: readonly unknown[] = [],
  ) {}

  toString(): string {
    return this.value
  }
}

export const raw = (value: string, bindings: readonly unknown[] = []): Expression => new Expression(value, bindings)

/**
 * Turns `select * from users where id = ?` + bindings into a Kysely RawBuilder, so each dialect gets its own
 * placeholders ($1 on Postgres). `?` inside quoted strings isn't special-cased: bind such values instead.
 */
export function rawWithBindings(query: string, bindings: readonly unknown[] = []): RawBuilder<unknown> {
  const fragments = query.split('?')
  if (fragments.length - 1 !== bindings.length) {
    throw new LogicError(`The query has ${fragments.length - 1} placeholders but ${bindings.length} bindings were given: ${query}`)
  }
  const strings = Object.assign([...fragments], { raw: [...fragments] }) as unknown as TemplateStringsArray
  return sql(strings, ...bindings)
}
