import type { TypedValidationRule } from '@orieljs/contracts'
import { applyReplacements, DEFAULT_MESSAGES } from '../messages'

let defaultRule: PasswordRule | (() => PasswordRule) | undefined

/**
 * Laravel's mixedCase pattern, `/(\p{Ll}+.*\p{Lu})|(\p{Lu}+.*\p{Ll})/u`, matches when one line (`.` stops at a line
 * break) holds a lower and an upper case letter. Checked line by line, since that pattern backtracks cubically on a
 * long run of letters in one case.
 */
function hasMixedCase(value: string): boolean {
  return value.split(/[\n\r\u2028\u2029]/).some((line) => /\p{Ll}/u.test(line) && /\p{Lu}/u.test(line))
}

/**
 * Laravel's Illuminate\Validation\Rules\Password: a string of at least `min` characters (8 by default), plus the
 * checks you add: letters(), mixedCase(), numbers(), symbols(), max(). Every failing check adds its own message.
 * Rule.password() returns the application default (PasswordRule.defaults()). (Laravel's uncompromised() is not
 * ported: it calls an outside service.)
 */
export class PasswordRule implements TypedValidationRule<{ value: string }> {
  /** A passing value is a string (for the validated data's type); never set at run time. */
  declare readonly __typing?: { value: string }
  #min: number
  #max: number | undefined
  #letters = false
  #mixedCase = false
  #numbers = false
  #symbols = false

  constructor(min = 8) {
    this.#min = Math.max(1, min)
  }

  /** A password rule of at least `size` characters: PasswordRule.min(12).mixedCase(). */
  static min(size: number): PasswordRule {
    return new PasswordRule(size)
  }

  /**
   * With an argument, sets the default (Laravel's Password::defaults(fn () => ...), in a provider's boot());
   * `null` resets it. Without one, returns a copy of the default: PasswordRule.min(8) unless set.
   */
  static defaults(): PasswordRule
  static defaults(rule: PasswordRule | (() => PasswordRule) | null): void
  static defaults(rule?: PasswordRule | (() => PasswordRule) | null): PasswordRule | void {
    if (rule !== undefined) {
      defaultRule = rule ?? undefined
      return
    }
    const resolved = typeof defaultRule === 'function' ? defaultRule() : defaultRule
    return resolved === undefined ? new PasswordRule(8) : resolved.#copy()
  }

  min(size: number): this {
    this.#min = Math.max(1, size)
    return this
  }

  max(size: number): this {
    this.#max = size
    return this
  }

  /** At least one letter. */
  letters(): this {
    this.#letters = true
    return this
  }

  /** At least one uppercase and one lowercase letter. */
  mixedCase(): this {
    this.#mixedCase = true
    return this
  }

  /** At least one number. */
  numbers(): this {
    this.#numbers = true
    return this
  }

  /** At least one symbol (punctuation, a symbol or a space). */
  symbols(): this {
    this.#symbols = true
    return this
  }

  validate(_attribute: string, value: unknown, fail: (message: string) => void): void {
    // :attribute stays for the Validator to fill, with the field's custom attribute name when it has one.
    const say = (key: string, replacements: Record<string, string> = {}) => fail(applyReplacements(DEFAULT_MESSAGES[key]!, replacements))
    if (typeof value !== 'string') return say('string')
    const length = [...value].length
    if (length < this.#min) say('min.string', { min: String(this.#min) })
    if (this.#max !== undefined && length > this.#max) say('max.string', { max: String(this.#max) })
    // Laravel's order and patterns (mixedCase's as hasMixedCase() checks it).
    if (this.#mixedCase && !hasMixedCase(value)) say('password.mixed')
    if (this.#letters && !/\p{L}/u.test(value)) say('password.letters')
    if (this.#symbols && !/\p{Z}|\p{S}|\p{P}/u.test(value)) say('password.symbols')
    if (this.#numbers && !/\p{N}/u.test(value)) say('password.numbers')
  }

  #copy(): PasswordRule {
    const copy = new PasswordRule(this.#min)
    copy.#max = this.#max
    copy.#letters = this.#letters
    copy.#mixedCase = this.#mixedCase
    copy.#numbers = this.#numbers
    copy.#symbols = this.#symbols
    return copy
  }
}
