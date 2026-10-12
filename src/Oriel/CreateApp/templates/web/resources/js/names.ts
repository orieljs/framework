/** "Ada Lovelace" → "AL", "Ada" → "A": the avatar's initials (Laravel's useInitials). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const first = words[0]!.charAt(0)
  return (words.length === 1 ? first : first + words.at(-1)!.charAt(0)).toUpperCase()
}

/** "Ada Lovelace" → "Ada": the top bar's greeting and the dashboard's. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}
