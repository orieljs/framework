import { DatabaseManager, token, type Token } from '@orieljs/contracts'
import { facade } from '@orieljs/support'
import type { DatabaseManagerImpl } from './DatabaseManager'
import { raw } from './Query/Expression'
import type { SchemaBuilder } from './Schema/Builder'

/**
 * The DB facade: DB.table('users').get(), DB.transaction(fn), DB.connection('pgsql'), DB.kysely().
 * DB.raw() works without an application (it only builds an Expression).
 */
export const DB = facade(DatabaseManager as unknown as Token<DatabaseManagerImpl>, { raw } as { raw: typeof raw })

/** The Schema facade's binding: the default connection's SchemaBuilder (DatabaseServiceProvider binds it). */
export const SchemaBuilderToken = token<SchemaBuilder>('Database.SchemaBuilder')

/** The Schema facade: Schema.create('posts', (t) => { … }), Schema.table(…), Schema.dropIfExists(…). */
export const Schema = facade(SchemaBuilderToken)
