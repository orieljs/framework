import { Blueprint, DB, LogicError, type Connection } from '@orieljs/database'
import { describe, expect, test } from 'vitest'
import { compileOnly } from './support/drivers'

const sqlite = compileOnly('sqlite')
const pg = compileOnly('pgsql')
const mysql = compileOnly('mysql')

/** The DDL a blueprint compiles to on one connection. */
function ddl(connection: Connection, table: string, callback: (t: Blueprint) => void, creating = true): string[] {
  const blueprint = new Blueprint(table, creating)
  callback(blueprint)
  return connection.getSchemaBuilder().grammar.compile(blueprint).map((statement) => connection.compile(statement).sql)
}

const users = (t: Blueprint) => {
  t.id()
  t.string('name')
  t.string('email').unique()
  t.timestamp('email_verified_at').nullable()
  t.string('password')
  t.rememberToken()
  t.timestamps()
}

describe('create table (Laravel\'s users migration)', () => {
  test('sqlite', () => {
    expect(ddl(sqlite, 'users', users)).toEqual([
      'create table "users" ("id" integer primary key autoincrement not null, "name" varchar not null, "email" varchar not null, ' +
        '"email_verified_at" datetime, "password" varchar not null, "remember_token" varchar, "created_at" datetime, "updated_at" datetime)',
      'create unique index "users_email_unique" on "users" ("email")',
    ])
  })

  test('pgsql', () => {
    expect(ddl(pg, 'users', users)).toEqual([
      'create table "users" ("id" bigserial not null primary key, "name" varchar(255) not null, "email" varchar(255) not null, ' +
        '"email_verified_at" timestamp(0) without time zone null, "password" varchar(255) not null, "remember_token" varchar(100) null, ' +
        '"created_at" timestamp(0) without time zone null, "updated_at" timestamp(0) without time zone null)',
      'alter table "users" add constraint "users_email_unique" unique ("email")',
    ])
  })

  test('mysql', () => {
    expect(ddl(mysql, 'users', users)).toEqual([
      'create table `users` (`id` bigint unsigned not null auto_increment primary key, `name` varchar(255) not null, `email` varchar(255) not null, ' +
        '`email_verified_at` timestamp null, `password` varchar(255) not null, `remember_token` varchar(100) null, ' +
        "`created_at` timestamp null, `updated_at` timestamp null) default character set utf8mb4 collate 'utf8mb4_unicode_ci'",
      'alter table `users` add unique `users_email_unique`(`email`)',
    ])
  })
})

describe('column types, defaults and foreign keys', () => {
  const posts = (t: Blueprint) => {
    t.id()
    t.foreignId('user_id').constrained().cascadeOnDelete()
    t.boolean('published').default(false)
    t.decimal('price', 10, 2).default(0)
    t.enum('status', ['draft', 'live']).default('draft')
    t.string('motto').default("it's")
    t.json('meta').nullable()
    t.timestamp('seen_at').useCurrent()
    t.softDeletes()
  }

  test('sqlite puts foreign keys inside create table', () => {
    expect(ddl(sqlite, 'posts', posts)).toEqual([
      'create table "posts" ("id" integer primary key autoincrement not null, "user_id" integer not null, ' +
        `"published" tinyint(1) not null default '0', "price" numeric not null default '0', ` +
        `"status" varchar check ("status" in ('draft', 'live')) not null default 'draft', "motto" varchar not null default 'it''s', ` +
        '"meta" text, "seen_at" datetime not null default CURRENT_TIMESTAMP, "deleted_at" datetime, ' +
        'foreign key ("user_id") references "users" ("id") on delete cascade)',
    ])
  })

  test('pgsql and mysql add foreign keys after the table', () => {
    const pgSql = ddl(pg, 'posts', posts)
    expect(pgSql[0]).toContain('"user_id" bigint not null, "published" boolean not null default \'0\', "price" decimal(10, 2) not null default \'0\'')
    expect(pgSql[0]).toContain(`"status" varchar(255) check ("status" in ('draft', 'live')) not null default 'draft'`)
    expect(pgSql[0]).toContain('"meta" json null, "seen_at" timestamp(0) without time zone not null default CURRENT_TIMESTAMP')
    expect(pgSql[1]).toBe('alter table "posts" add constraint "posts_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete cascade')

    const mySql = ddl(mysql, 'posts', posts)
    expect(mySql[0]).toContain("`user_id` bigint unsigned not null, `published` tinyint(1) not null default '0'")
    expect(mySql[0]).toContain("`status` enum('draft', 'live') not null default 'draft', `motto` varchar(255) not null default 'it''s'")
    expect(mySql[1]).toBe('alter table `posts` add constraint `posts_user_id_foreign` foreign key (`user_id`) references `users` (`id`) on delete cascade')
  })

  test('morphs, composite keys and explicit index names', () => {
    expect(ddl(pg, 'taggables', (t) => {
      t.morphs('taggable')
      t.unsignedBigInteger('tag_id')
      t.primary(['tag_id', 'taggable_id', 'taggable_type'])
      t.index('tag_id', 'by_tag')
    }).slice(1)).toEqual([
      'create index "taggables_taggable_type_taggable_id_index" on "taggables" ("taggable_type", "taggable_id")',
      'alter table "taggables" add primary key ("tag_id", "taggable_id", "taggable_type")',
      'create index "by_tag" on "taggables" ("tag_id")',
    ])
    expect(ddl(sqlite, 'pivot', (t) => {
      t.integer('a')
      t.integer('b')
      t.primary(['a', 'b'])
    })).toEqual(['create table "pivot" ("a" integer not null, "b" integer not null, primary key ("a", "b"))'])
  })

  test('comments: MySQL inline, Postgres as a statement, SQLite ignores them', () => {
    expect(ddl(mysql, 't', (t) => void t.string('x').comment("it's"))[0]).toContain("`x` varchar(255) not null comment 'it''s'")
    expect(ddl(pg, 't', (t) => void t.string('x').comment("it's"))[1]).toBe(`comment on column "t"."x" is 'it''s'`)
    expect(ddl(sqlite, 't', (t) => void t.string('x').comment('ignored'))).toHaveLength(1)
  })
})

describe('changing a table', () => {
  const change = (t: Blueprint) => {
    t.string('nickname').nullable().after('name')
    t.index('name')
    t.renameColumn('password', 'secret')
    t.dropColumn('remember_token')
  }

  test('each driver', () => {
    expect(ddl(sqlite, 'users', change, false)).toEqual([
      'alter table "users" add column "nickname" varchar',
      'create index "users_name_index" on "users" ("name")',
      'alter table "users" rename column "password" to "secret"',
      'alter table "users" drop column "remember_token"',
    ])
    expect(ddl(pg, 'users', change, false)[0]).toBe('alter table "users" add column "nickname" varchar(255) null')
    expect(ddl(mysql, 'users', change, false)).toEqual([
      'alter table `users` add `nickname` varchar(255) null after `name`',
      'alter table `users` add index `users_name_index`(`name`)',
      'alter table `users` rename column `password` to `secret`',
      'alter table `users` drop column `remember_token`',
    ])
  })

  test('dropping indexes and keys by conventional name', () => {
    const drops = (t: Blueprint) => {
      t.dropUnique(['email'])
      t.dropIndex(['name'])
      t.dropForeign(['team_id'])
    }
    expect(ddl(pg, 'users', drops, false)).toEqual([
      'alter table "users" drop constraint "users_email_unique"',
      'drop index "users_name_index"',
      'alter table "users" drop constraint "users_team_id_foreign"',
    ])
    expect(ddl(mysql, 'users', drops, false)).toEqual([
      'alter table `users` drop index `users_email_unique`',
      'alter table `users` drop index `users_name_index`',
      'alter table `users` drop foreign key `users_team_id_foreign`',
    ])
  })

  test('SQLite: a new foreign id carries an inline reference; other key changes rebuild the live table', () => {
    expect(ddl(sqlite, 'posts', (t) => void t.foreignId('team_id').nullable().constrained(), false)).toEqual([
      'alter table "posts" add column "team_id" integer references "teams" ("id")',
    ])
    for (const change of [(t: Blueprint) => t.dropForeign(['team_id']), (t: Blueprint) => t.primary('id'), (t: Blueprint) => t.dropPrimary()]) {
      expect(() => ddl(sqlite, 'posts', change, false)).toThrow(LogicError)
      expect(() => ddl(sqlite, 'posts', change, false)).toThrow(
        'On SQLite, changing [posts] rebuilds the table from its live definition: run the blueprint with Schema.table().',
      )
    }
    expect(() => ddl(sqlite, 'posts', (t) => t.dropForeign('posts_team_id_foreign'), false)).toThrow(
      'This database driver does not support dropping foreign keys by name.',
    )
  })

  test('raw defaults are written as-is', () => {
    expect(ddl(sqlite, 't', (t) => void t.integer('n').default(DB.raw('(1 + 1)')))[0]).toBe('create table "t" ("n" integer not null default (1 + 1))')
  })
})
