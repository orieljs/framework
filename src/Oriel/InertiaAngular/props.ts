/** The value at a dotted path of the page props (`'user.posts'`), like the official adapters' `get()`. */
export function valueAt(props: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined), props)
}
