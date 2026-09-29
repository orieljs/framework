import type { DatabaseConnection } from '@orieljs/contracts'

/**
 * Laravel's add()/acquire(): insert the row unless its key exists, and otherwise take the row over only when it has
 * expired. Returns whether the row is now this caller's. `row` holds the `key` and `expiration` columns.
 *
 * The insert never fails on a taken key (insertOrIgnore), so it can't abort the caller's transaction on Postgres and
 * needs no savepoint or queue: concurrent callers, in one transaction or in several, only wait on the database's own
 * row locks.
 */
export async function insertOrTakeOver(connection: DatabaseConnection, table: string, row: Record<string, unknown>): Promise<boolean> {
  if ((await connection.table(table).insertOrIgnore(row)) === 1) return true
  const now = Math.floor(Date.now() / 1000)
  return (await connection.table(table).where('key', row.key).where('expiration', '<=', now).update(row)) > 0
}
