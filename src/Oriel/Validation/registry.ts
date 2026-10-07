import type { BuiltinRule } from './parse'
import { authRules } from './rules/auth'
import { databaseRules } from './rules/database'
import { fileRules } from './rules/file'
import { formatRules } from './rules/format'
import { presenceRules } from './rules/presence'
import { sizeRules } from './rules/size'
import { typeRules } from './rules/type'

/** Every built-in rule, merged. Later tasks (database rules) add their own spread here. */
export const builtinRules: Record<string, BuiltinRule> = {
  ...presenceRules,
  ...typeRules,
  ...formatRules,
  ...sizeRules,
  ...fileRules,
  ...databaseRules,
  ...authRules,
}
