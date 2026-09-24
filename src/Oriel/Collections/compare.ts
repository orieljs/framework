export type Operator = '=' | '==' | '===' | '!=' | '!==' | '<>' | '<' | '<=' | '>' | '>='

export function compare(left: unknown, operator: Operator, right: unknown): boolean {
  switch (operator) {
    case '=':
    case '==':
      return left == right
    case '===':
      return left === right
    case '!=':
    case '<>':
      return left != right
    case '!==':
      return left !== right
    case '<':
      return (left as number) < (right as number)
    case '<=':
      return (left as number) <= (right as number)
    case '>':
      return (left as number) > (right as number)
    case '>=':
      return (left as number) >= (right as number)
  }
}

/** Ascending comparator: null/undefined last; numbers numerically; everything else by localeCompare. */
export function ascending(a: unknown, b: unknown): number {
  const aNil = a === null || a === undefined
  const bNil = b === null || b === undefined
  if (aNil || bNil) return aNil === bNil ? 0 : aNil ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  return String(a).localeCompare(String(b))
}
