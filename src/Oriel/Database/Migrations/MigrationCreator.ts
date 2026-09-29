import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Str } from '@orieljs/support'
import { LogicError } from '../errors'

/** Laravel 11's migration.create stub: an anonymous class, the form the Migrator loads. */
export const MIGRATION_CREATE_STUB = `import { Migration, Schema } from '{{ importSource }}'

export default class extends Migration {
  async up() {
    await Schema.create('{{ table }}', (table) => {
      table.id()
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('{{ table }}')
  }
}
`

/** Laravel 11's migration.update stub. */
export const MIGRATION_UPDATE_STUB = `import { Migration, Schema } from '{{ importSource }}'

export default class extends Migration {
  async up() {
    await Schema.table('{{ table }}', (table) => {
      //
    })
  }

  async down() {
    await Schema.table('{{ table }}', (table) => {
      //
    })
  }
}
`

/** Laravel 11's blank migration stub. */
export const MIGRATION_STUB = `import { Migration } from '{{ importSource }}'

export default class extends Migration {
  async up() {
    //
  }

  async down() {
    //
  }
}
`

/**
 * Laravel's TableGuesser: create_posts_table → ['posts', true], add_votes_to_users_table → ['users', false].
 * Returns undefined when the name says nothing about a table.
 */
export function guessTable(migration: string): { table: string; create: boolean } | undefined {
  const create = /^create_(\w+?)(?:_table)?$/.exec(migration)
  if (create) return { table: create[1]!, create: true }
  const change = /_(?:to|from|in)_(\w+?)(?:_table)?$/.exec(migration)
  if (change) return { table: change[1]!, create: false }
  return undefined
}

/** Laravel's date prefix, Y_m_d_His (UTC). */
export function migrationDatePrefix(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}_${pad(date.getUTCMonth() + 1)}_${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

export interface CreateMigrationOptions {
  /** The table to create (--create). */
  create?: string
  /** The table to change (--table). */
  table?: string
  /** The package the migration imports Migration and Schema from (default '@orieljs/framework'). */
  importSource?: string
  /** For tests: the timestamp of the file name. */
  date?: Date
}

/** Laravel's MigrationCreator: writes <path>/<Y_m_d_His>_<name>.ts from the create, update or blank stub. */
export class MigrationCreator {
  /** Returns the path of the new file. */
  create(name: string, path: string, options: CreateMigrationOptions = {}): string {
    const snake = Str.snake(name.trim())
    let table = options.table ?? options.create
    let create = options.create !== undefined
    if (table === undefined) {
      const guessed = guessTable(snake)
      if (guessed) ({ table, create } = guessed)
    }
    const stub = table === undefined ? MIGRATION_STUB : create ? MIGRATION_CREATE_STUB : MIGRATION_UPDATE_STUB
    const file = join(path, `${migrationDatePrefix(options.date)}_${snake}.ts`)
    if (existsSync(file)) throw new LogicError(`Migration [${file}] already exists.`)
    mkdirSync(path, { recursive: true })
    writeFileSync(
      file,
      stub.replaceAll('{{ importSource }}', options.importSource ?? '@orieljs/framework').replaceAll('{{ table }}', table ?? ''),
    )
    return file
  }
}
