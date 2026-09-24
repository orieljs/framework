const CASTS: Record<string, string | boolean | null> = {
  'true': true, '(true)': true,
  'false': false, '(false)': false,
  'null': null, '(null)': null,
  'empty': '', '(empty)': '',
}

export function env<T = undefined>(key: string, defaultValue?: T | (() => T)): T | string | boolean | null {
  const raw = process.env[key]
  if (raw === undefined) return typeof defaultValue === 'function' ? (defaultValue as () => T)() : (defaultValue as T)
  const lower = raw.toLowerCase()
  if (Object.hasOwn(CASTS, lower)) return CASTS[lower]!
  const quoted = /^(["'])(.*)\1$/s.exec(raw)
  return quoted ? quoted[2]! : raw
}
