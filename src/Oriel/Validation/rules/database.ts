import { DatabaseManager } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import type { BuiltinRule } from '../parse'

/**
 * The column to query when a unique/exists rule doesn't name one: the attribute itself, except for a
 * wildcard-expanded field like "items.0.email", which checks the last non-numeric segment ("email") rather than a
 * column literally named after the path (Laravel's guessColumnForQuery).
 */
export function guessColumn(attribute: string, expandedFromWildcard = false): string {
  if (!expandedFromWildcard) return attribute
  return attribute.split('.').filter((segment) => !/^\d+$/.test(segment)).at(-1) ?? attribute
}

/** Laravel's idiom `unique:users,email,NULL,id` (and an empty or null ignore) means "exclude nothing". */
function isNoExcept(except: unknown): boolean {
  return except === undefined || except === null || except === '' || except === 'NULL'
}

/**
 * Shared query shape behind both `unique`/`exists` string rules and `Rule.unique()`/`Rule.exists()` (Review Focus
 * #2): resolve DatabaseManager, filter table/column on value, optionally exclude a record by idColumn/except, and
 * report whether any row matches. Kept in one place so a future fix to this path can't miss one of the two callers.
 */
export async function matchingRecordExists(
  table: string,
  column: string,
  value: unknown,
  except?: unknown,
  idColumn = 'id',
): Promise<boolean> {
  const db = inject(DatabaseManager)
  let query = db.connection().table(table).where(column, value)
  if (!isNoExcept(except)) query = query.where(idColumn, '!=', except)
  return query.exists()
}

export const databaseRules: Record<string, BuiltinRule> = {
  unique: {
    validate: async (ctx) => {
      const [table, column, except, idColumn] = ctx.parameters
      return !(await matchingRecordExists(table!, column || guessColumn(ctx.attribute, ctx.expandedFromWildcard), ctx.value, except, idColumn || 'id'))
    },
    messageKey: () => 'unique',
  },
  exists: {
    validate: async (ctx) => {
      const [table, column] = ctx.parameters
      return matchingRecordExists(table!, column || guessColumn(ctx.attribute, ctx.expandedFromWildcard), ctx.value)
    },
    messageKey: () => 'exists',
  },
}
