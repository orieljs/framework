import type { BuiltinRule } from './parse'
import { acceptanceRules } from './rules/acceptance'
import { arrayRules } from './rules/array'
import { authRules } from './rules/auth'
import { databaseRules } from './rules/database'
import { dateRules } from './rules/date'
import { excludeRules } from './rules/exclude'
import { fileRules } from './rules/file'
import { formatRules } from './rules/format'
import { networkRules } from './rules/network'
import { numericRules } from './rules/numeric'
import { presenceRules } from './rules/presence'
import { prohibitedRules } from './rules/prohibited'
import { sizeRules } from './rules/size'
import { timezoneRules } from './rules/timezone'
import { typeRules } from './rules/type'

/** Every built-in rule, merged. Later tasks (database rules) add their own spread here. */
export const builtinRules: Record<string, BuiltinRule> = {
  ...presenceRules,
  ...acceptanceRules,
  ...prohibitedRules,
  ...excludeRules,
  ...typeRules,
  ...arrayRules,
  ...formatRules,
  ...dateRules,
  ...networkRules,
  ...timezoneRules,
  ...sizeRules,
  ...numericRules,
  ...fileRules,
  ...databaseRules,
  ...authRules,
}
