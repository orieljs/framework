import type { ValidationRule } from '@orieljs/contracts'
import { applyReplacements, DEFAULT_MESSAGES, defaultAttributeName } from './messages'
import { guessColumn, matchingRecordExists } from './rules/database'
import { PasswordRule } from './rules/password'

/**
 * Base for the fluent builders. Each one reports under a built-in rule name (`in`, `unique`, `exists`), so when it
 * runs inside a Validator its failure goes through exactly the same lookup as the string rule: custom messages
 * ("email.unique", "items.*.email.unique", "unique"), custom attributes, then the default text. Called directly
 * as a plain ValidationRule, validate() fails with the default English message.
 */
export abstract class BuiltinRuleObject implements ValidationRule {
  abstract readonly ruleName: string

  abstract passes(attribute: string, value: unknown, data: Record<string, unknown>, expandedFromWildcard?: boolean): boolean | Promise<boolean>

  // Declares all 4 contract parameters so a subclass's inferred type (from `Rule.in(...)` etc.) still accepts a
  // call with the full 4-arg ValidationRule.validate signature, as Rule.test.ts makes.
  async validate(attribute: string, value: unknown, fail: (message: string) => void, data: Record<string, unknown>, expandedFromWildcard = false): Promise<void> {
    if (await this.passes(attribute, value, data, expandedFromWildcard)) return
    fail(applyReplacements(DEFAULT_MESSAGES[this.ruleName]!, { attribute: defaultAttributeName(attribute) }))
  }
}

class InRule extends BuiltinRuleObject {
  readonly ruleName = 'in'

  constructor(private readonly values: readonly unknown[]) {
    super()
  }

  passes(_attribute: string, value: unknown): boolean {
    return this.values.map(String).includes(String(value))
  }
}

/** Structural shape of Database's Model — duck-typed so this package never imports `@orieljs/database` (B27). */
interface ModelInstanceLike {
  getKey(): unknown
  getKeyName(): string
}

function isModelInstance(value: unknown): value is ModelInstanceLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ModelInstanceLike).getKey === 'function' &&
    typeof (value as ModelInstanceLike).getKeyName === 'function'
  )
}

class UniqueRule extends BuiltinRuleObject {
  readonly ruleName = 'unique'
  private exceptId: unknown
  private idColumnName: string | undefined

  constructor(
    private readonly table: string,
    private readonly column?: string,
  ) {
    super()
  }

  /**
   * Excludes the current record from the uniqueness check. Laravel's `Rule::unique('users')->ignore($user)` accepts
   * a model directly (the common case: "update your profile without changing your email"), so a model instance is
   * bound by its key (`getKey()`/`getKeyName()`), not the object itself — the object would reach the query builder
   * as an opaque value and either be rejected by the driver or stringified (B27). A plain id still works as before;
   * null (or "NULL") excludes nothing.
   */
  ignore(id: unknown, idColumn?: string): this {
    if (isModelInstance(id)) {
      this.exceptId = id.getKey()
      this.idColumnName = idColumn ?? id.getKeyName()
    } else {
      this.exceptId = id
      this.idColumnName = idColumn ?? 'id'
    }
    return this
  }

  async passes(attribute: string, value: unknown, _data?: Record<string, unknown>, expandedFromWildcard = false): Promise<boolean> {
    const column = this.column ?? guessColumn(attribute, expandedFromWildcard)
    return !(await matchingRecordExists(this.table, column, value, this.exceptId, this.idColumnName ?? 'id'))
  }
}

class ExistsRule extends BuiltinRuleObject {
  readonly ruleName = 'exists'

  constructor(
    private readonly table: string,
    private readonly column?: string,
  ) {
    super()
  }

  passes(attribute: string, value: unknown, _data?: Record<string, unknown>, expandedFromWildcard = false): Promise<boolean> {
    return matchingRecordExists(this.table, this.column ?? guessColumn(attribute, expandedFromWildcard), value)
  }
}

/** Fluent rule-object builders, for when a plain string rule can't express what's needed (e.g. .ignore()). */
export const Rule = {
  in: (values: readonly unknown[]): InRule => new InRule(values),
  unique: (table: string, column?: string): UniqueRule => new UniqueRule(table, column),
  exists: (table: string, column?: string): ExistsRule => new ExistsRule(table, column),
  /** Laravel's Password::defaults(): the application's password rule (at least 8 characters unless PasswordRule.defaults() changed it). */
  password: (): PasswordRule => PasswordRule.defaults(),
}
