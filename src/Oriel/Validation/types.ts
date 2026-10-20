/**
 * The validated data's types, read from the rules (`InferValidatedType<typeof rules>`). They live in the contracts,
 * so the request's validate() and Live's validate() can use them too: `@orieljs/contracts` has the rule table
 * (`ValidationRuleTypes`) and `RuleTyping`.
 */
export type { InferRuleType, InferValidatedType } from '@orieljs/contracts'
