/** One rule of a rule string: `max:255` is `max` with the parameters `255`. The range is the rule's, in the string. */
export interface RuleSegment {
  name: string
  parameters: string | null
  range: [number, number]
}

/**
 * The rules of a rule string, split as the validator splits it (parse.ts): on every `|`, empty rules skipped, the name
 * up to the first `:`. A pattern with a `|` in it has to be an array item; in a rule string it is two rules.
 */
export function ruleSegments(value: string): RuleSegment[] {
  const segments: RuleSegment[] = []
  let start = 0
  for (const part of value.split('|')) {
    if (part !== '') {
      const colon = part.indexOf(':')
      segments.push({
        name: colon === -1 ? part : part.slice(0, colon),
        parameters: colon === -1 ? null : part.slice(colon + 1),
        range: [start, start + part.length],
      })
    }
    start += part.length + 1
  }
  return segments
}

/**
 * Rules the validator reads as flags (Validator.ts's RULE_FLAGS) rather than looking them up. ide:info lists them from
 * alpha.11 on; an app on an earlier version leaves them out, and they are valid in every app.
 */
const FLAGS = ['bail', 'nullable', 'sometimes']

/** Every rule name a rule string may use in the app: the ones ide:info lists, and the flags. */
export function ruleNames(rules: readonly string[]): string[] {
  return [...new Set([...rules, ...FLAGS])].sort()
}
