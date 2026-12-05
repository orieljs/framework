# Database: getting started

Your app talks to SQLite, PostgreSQL or MySQL through one API: raw SQL with the `DB` facade, the query builder, and
your models.

## Introduction

Oriel reaches your database through [Kysely](https://kysely.dev), with three drivers:

- **SQLite**, with `better-sqlite3` on Node and Bun's own `bun:sqlite` on Bun. A new app uses it, so you need no
  database server to start. On Bun, SQLite reads a column name it doesn't know as a string, so a mistyped column
  in a query gives back its own name instead of an error; Node's SQLite refuses it, so your tests there catch it.
- **PostgreSQL**, with `pg`.
- **MySQL**, with `mysql2`.

`pg` and `mysql2` aren't installed with the framework: install the one you need, `npm install pg` or
`npm install mysql2`. A driver is loaded the first time your app queries the database.

### Configuration

Your connections are in `config/database.ts`. `default` names the one your app uses, `sqlite` unless
`DB_CONNECTION` names another:

```ts
declare const basePath: string
declare function join(...paths: string[]): string
// ---cut---
const database = {
  default: env('DB_CONNECTION', 'sqlite'),
  connections: {
    sqlite: { driver: 'sqlite', database: env('DB_DATABASE', join(basePath, 'database/database.sqlite')) },
    pgsql: { driver: 'pgsql', host: env('DB_HOST', '127.0.0.1'), port: Number(env('DB_PORT', 5432)), database: env('DB_DATABASE', 'oriel') },
  },
}
```

Each connection takes `host`, `port`, `database`, `username` and `password`, read from the `DB_*` variables of your
`.env` (see [Databases and migrations](installation.md#databases-and-migrations)). `pool.max` is the size of the
connection pool, 10 unless you set it (`DB_POOL_MAX` in a new app; with several workers, see
[Every core](deployment.md#every-core)). A `pgsql` connection takes a `search_path`, and a `mysql` one a `charset`,
`utf8mb4` unless you set it.

#### SQLite configuration

A SQLite connection's `database` is the path of the database file. A new app's is `database/database.sqlite`, as an
absolute path, since a relative one is opened from the folder your app runs in; `migrate` creates the file. `:memory:`
gives a database in memory, which your tests use.

SQLite checks foreign keys, as `foreign_key_constraints: true` asks; set it to `false` to turn the checks off. Changing
a table on SQLite rebuilds it: [SQLite and schema changes](migrations.md#sqlite-and-schema-changes) explains.

A file database runs in WAL mode. Three keys set it, the ones Laravel's SQLite connection has (Laravel leaves them
`null`, SQLite's own), and a new app's connection lists them:

| Key | Default | What it is |
| --- | --- | --- |
| `journal_mode` | `'wal'` | `'delete'`, `'truncate'`, `'persist'`, `'memory'`, `'wal'` or `'off'` |
| `synchronous` | `'normal'` in WAL mode, else SQLite's own (`'full'`) | `'off'`, `'normal'`, `'full'` or `'extra'` |
| `busy_timeout` | `5000` | How long a query waits for a lock held by another process, in milliseconds |

`null` leaves a setting as SQLite has it. In WAL mode a write doesn't wait for a full sync to disk, and readers don't
wait for writers, so several processes (`oriel serve --workers`, a queue worker) can share the file. SQLite keeps two
files beside the database, `database.sqlite-wal` and `database.sqlite-shm` (a new app's `.gitignore` covers them), so
copying `database.sqlite` alone while the app runs can miss recent writes: back it up with
`sqlite3 database/database.sqlite ".backup backup.sqlite"`, or `VACUUM INTO 'backup.sqlite'`. Keep the file on a local
disk: WAL needs shared memory, which a network share doesn't give. For the rollback journal SQLite used before, set
`journal_mode: 'delete'` and `synchronous: 'full'`.

#### Configuration using URLs

A `pgsql` or `mysql` connection can take a single `url`, such as the one a hosting provider gives you, in `DB_URL`:

```dotenv
DB_URL=postgresql://user:secret@db.example.com:5432/blog
```

A URL's parts win over the separate keys. A SQLite connection ignores `url`: give it a `database` path.

> [!NOTE]
> Laravel's read and write connections, its `sqlsrv` driver and a connection's table `prefix` aren't in Oriel. A new
> app's `config/database.ts` keeps a `prefix: ''` line from Laravel's file, which nothing reads.

## Running SQL queries

The `DB` facade runs raw SQL on the default connection. Every method is async.

#### Running a select query

`DB.select()` runs a `select`, with the values for its `?` placeholders in an array, and returns the rows as objects:

```ts title="app/Http/Controllers/UserController.ts"
import { DB } from '@orieljs/framework'
import { Controller } from './Controller'

export class UserController extends Controller {
  /** Show a list of all of the application's users. */
  async index() {
    const users = await DB.select<{ id: number; name: string }>('select * from users where active = ?', [1])

    return { users }
  }
}
```

The values are bound, never written into the SQL, so they are safe from SQL injection. The type you give the rows is
a cast, not a check.

> [!NOTE]
> Laravel also takes named bindings (`:id`). Oriel takes `?` only, and finds them by splitting the SQL at each `?`,
> so a `?` inside a string, or PostgreSQL's `?` operator, counts as one too: pass such text as a binding.

#### Using multiple database connections

`DB.connection()` returns another connection of `config/database.ts`, with `select()`, `statement()`,
`affectingStatement()`, `table()` and `transaction()`:

```ts
const users = await DB.connection('sqlite').select('select * from users')
```

`DB.usingConnection('sqlite', () => ...)` runs a function with another connection as the default, and puts the default
back after it.

#### Using Kysely

Oriel's queries run on Kysely. `DB.kysely()` returns the connection's Kysely instance, for a query the query builder
doesn't write; inside a transaction it is the transaction's, so its queries join it:

```ts
const rows = await DB.kysely().selectFrom('users').select(['id', 'name']).where('votes', '>', 100).execute()
```

#### Running an insert statement

```ts
await DB.insert('insert into users (id, name) values (?, ?)', [1, 'Marc'])
```

#### Running an update statement

`DB.update()` returns the number of rows it changed:

```ts
const affected = await DB.update('update users set votes = 100 where name = ?', ['Anita'])
```

#### Running a delete statement

`DB.delete()` returns the number of rows it deleted:

```ts
const deleted = await DB.delete('delete from users')
```

#### Running a general statement

`DB.statement()` runs SQL that returns nothing, such as a schema change, and `DB.affectingStatement()` returns the
number of rows a statement changed:

```ts
await DB.statement('drop table users')
```

#### Raw expressions

`DB.raw()` makes an expression the query builder writes as it is, with its own bindings:

```ts
const users = await DB.table('users').select(DB.raw('count(*) as user_count, status')).groupBy('status').get()
```

A raw expression is SQL you write, so never put a user's input in it: bind it with `?` instead.


### Drivers

Each connection's driver is a package of its own: `better-sqlite3` for SQLite on Node, which a new app has (Bun has SQLite
built in), `pg` for PostgreSQL and `mysql2` for MySQL. Install the one you use:

```sh
npm install pg
```

A driver that isn't installed says so the first time the connection is used: `The pgsql connection needs the pg package.
Install it with: npm install pg`, with the command for your package manager.
### Values in bindings

Oriel turns some values into what the database stores: `true` and `false` become `1` and `0` (except on PostgreSQL,
which has booleans), a `Date` becomes its UTC time as `'2026-01-02 03:04:05'`, an object or an array becomes JSON,
and `undefined` becomes `null`.

Dates come back as strings, on every driver: your models' date casts turn them into `Date` objects.

## Database transactions

`DB.transaction()` runs a function in a transaction. When the function throws, the transaction is rolled back and the
error is thrown again; otherwise it is committed:

```ts
await DB.transaction(async () => {
  await DB.update('update users set votes = 1')

  await DB.delete('delete from posts')
})
```

The queries your function runs, through the facade, the query builder or your models, are in the transaction, and
those of other requests running at the same time aren't. A transaction inside another uses a savepoint, so an inner
one that throws rolls back only its own work. Inner transactions started at once, with `Promise.all()`, take turns: each
waits for the one before it to end, since rolling one back on the shared connection would undo the others' work too. So
an inner transaction mustn't wait on a sibling started beside it. The function's result is `transaction()`'s:

```ts
const user = await DB.transaction(async () => {
  const id = await DB.table('users').insertGetId({ name: 'Taylor', email: 'taylor@example.com', password: '' })

  return DB.table('users').where('id', id).first()
})
```

> [!NOTE]
> Laravel's `transaction()` takes a number of attempts for deadlocks as its second argument. Oriel's doesn't: catch
> the error and run it again yourself.

### Manually using transactions

`DB.beginTransaction()` starts a transaction that lasts, for every query on the connection, until `DB.commit()` or
`DB.rollBack()`:

```ts
await DB.beginTransaction()

try {
  await DB.update('update users set votes = 1')
  await DB.commit()
} catch (error) {
  await DB.rollBack()
  throw error
}
```

Prefer `transaction()`: a manual transaction takes in the queries of every request until it ends, which suits a
script or a test, not a request.

### Running code after the commit

`DB.afterCommit()` runs a function once the transaction it's called in commits, the outermost one when transactions
are nested, and never when it rolls back, as in Laravel. Called outside a transaction, it runs the function at once:

```ts
declare const sendWelcomeMail: () => Promise<void>
// ---cut---
await DB.transaction(async () => {
  await DB.table('users').insert({ name: 'Taylor', email: 'taylor@example.com', password: '' })

  await DB.afterCommit(() => sendWelcomeMail())
})
```

The function runs on the connection, outside the ended transaction, and an error it throws makes `transaction()`
reject, after the commit. An inner transaction that rolls back drops only the functions given inside it. A
transaction opened with `beginTransaction()` holds them too, until `commit()`, and `rollBack()` drops them. The one
`RefreshDatabase` and `DatabaseTransactions` open around each test holds none, as Laravel's: inside it, a test's own
transaction runs its functions when it commits. Queued jobs can wait for the commit in the same way (see
[Jobs and database transactions](queues.md#jobs-and-database-transactions)).

## Logging queries

`DB.enableQueryLog()` records each query the default connection runs, with its bindings and how many milliseconds it
took, and `DB.getQueryLog()` returns them:

```ts
DB.enableQueryLog()

await DB.table('users').get()

const queries = DB.getQueryLog() // [{ query: 'select * from "users"', bindings: [], time: 0.4 }]
```

A query that fails throws a `QueryError`, whose message ends with the connection's name and the SQL, and which has
`sql` and `bindings` fields.

> [!NOTE]
> Laravel's `DB::listen()` and its cumulative query time warnings, the `db` command and the `db:show` and `db:table`
> commands aren't in Oriel.

## Closing connections

Your app's server, its `oriel` commands and its queue workers close their database connections when they shut down. A
script of your own can end with `await app.shutdown()`, or close them with `await DB.disconnectAll()`;
`DB.disconnect('mysql')` closes one.
