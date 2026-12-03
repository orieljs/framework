/** Laravel's English lang/en/auth.php and lang/en/passwords.php. */
const LINES: Record<string, string> = {
  'auth.failed': 'These credentials do not match our records.',
  'auth.password': 'The provided password is incorrect.',
  'auth.throttle': 'Too many login attempts. Please try again in :seconds seconds.',
  'passwords.reset': 'Your password has been reset.',
  'passwords.sent': 'We have emailed your password reset link.',
  'passwords.throttled': 'Please wait before retrying.',
  'passwords.token': 'This password reset token is invalid.',
  'passwords.user': "We can't find a user with that email address.",
}

/**
 * Laravel's __(): the line for `key` with `:placeholders` filled (`:name`, `:Name` capitalized, `:NAME` upper-cased),
 * in one pass, as Laravel's `strtr()`: the longest placeholder first, and a value that holds a placeholder stays as
 * given. A key with no line comes back as is, so a sentence can be its own key:
 * __('auth.failed'), __('auth.throttle', { seconds: 30 }), __('A reset link will be sent if the account exists.').
 */
export function __(key: string, replace: Record<string, string | number> = {}): string {
  const line = LINES[key] ?? key
  const replacements = new Map<string, string>()
  // Laravel's order, so `:key` wins a tie with `:Key` or `:KEY` (a one-letter name).
  for (const [name, raw] of Object.entries(replace)) {
    const value = String(raw)
    replacements.set(`:${name.charAt(0).toUpperCase()}${name.slice(1)}`, value.charAt(0).toUpperCase() + value.slice(1))
    replacements.set(`:${name.toUpperCase()}`, value.toUpperCase())
    replacements.set(`:${name}`, value)
  }
  if (replacements.size === 0) return line
  const pattern = [...replacements.keys()]
    .sort((a, b) => b.length - a.length)
    .map((placeholder) => placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  return line.replace(new RegExp(pattern, 'g'), (placeholder) => replacements.get(placeholder)!)
}
