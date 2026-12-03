// The `items` table every stack reads, the same 10,000 rows everywhere: id 1–10,000, name "Item <id>",
// price (id * 7) % 1000. Written through psql and sqlite3, so the harness needs no packages of its own.
import { execFileSync } from 'node:child_process'

/** The SQL that (re)creates the table and its rows. */
export function seedSql() {
  const rows = Array.from({ length: 10_000 }, (_, i) => `(${i + 1},'Item ${i + 1}',${((i + 1) * 7) % 1000})`)
  const inserts = []
  for (let i = 0; i < rows.length; i += 1000) inserts.push(`INSERT INTO items (id, name, price) VALUES ${rows.slice(i, i + 1000).join(',')};`)
  return [
    'BEGIN;',
    'CREATE TABLE IF NOT EXISTS items (id integer primary key, name text not null, price integer not null);',
    'DELETE FROM items;',
    ...inserts,
    'COMMIT;',
  ].join('\n')
}

/** `base` (any database on the server) with its database replaced by `name`. */
export function databaseUrl(base, name) {
  const url = new URL(base)
  url.pathname = `/${name}`
  return url.toString()
}

/** Creates the PostgreSQL database `name` on `base`'s server when it doesn't exist. */
export function createDatabase(base, name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Not a plain database name: ${name}`)
  const found = execFileSync('psql', [base, '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${name}'`], { encoding: 'utf8' })
  if (found.trim() === '') execFileSync('psql', [base, '-qc', `CREATE DATABASE ${name}`])
}

/** Seeds a PostgreSQL database (`{ pgUrl, database }`, created if missing) or a SQLite file (`{ sqlite }`). */
export function seed(target) {
  if ('sqlite' in target) {
    execFileSync('sqlite3', [target.sqlite], { input: seedSql() })
    return
  }
  createDatabase(target.pgUrl, target.database)
  execFileSync('psql', [databaseUrl(target.pgUrl, target.database), '-q', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: `${seedSql()}\nANALYZE items;` })
}
