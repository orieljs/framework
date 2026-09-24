import type {
  DatabaseManager, Enumerable, Guard, MessageBag, OrielError, QueryBuilder, StatefulGuard, ValidationError, Validator,
} from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('query builder returns typed results', () => {
  type Row = { id: number; title: string }
  const db = {} as DatabaseManager
  expectTypeOf(db.table<Row>('posts').where('id', 1).first()).resolves.toEqualTypeOf<Row | undefined>()
  expectTypeOf(db.table<Row>('posts').get()).resolves.toEqualTypeOf<Enumerable<Row>>()
  expectTypeOf(db.table('posts').where('votes', '>', 100)).toMatchTypeOf<QueryBuilder>()
})

test('stateful guard extends guard', () => {
  expectTypeOf<StatefulGuard>().toMatchTypeOf<Guard>()
})

test('validation error is an OrielError with errors', () => {
  expectTypeOf<ValidationError>().toMatchTypeOf<OrielError>()
  expectTypeOf<ValidationError['errors']>().toEqualTypeOf<Record<string, string[]>>()
  expectTypeOf<ReturnType<Validator['errors']>>().toEqualTypeOf<MessageBag>()
})
