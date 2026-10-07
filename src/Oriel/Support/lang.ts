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
 * longest placeholder first. A key with no line comes back as is, so a sentence can be its own key:
 * __('auth.failed'), __('auth.throttle', { seconds: 30 }), __('A reset link will be sent if the account exists.').
 */
export function __(key: string, replace: Record<string, string | number> = {}): string {
  let line = LINES[key] ?? key
  const names = Object.keys(replace).sort((a, b) => b.length - a.length)
  for (const name of names) {
    const value = String(replace[name])
    const capitalized = name.charAt(0).toUpperCase() + name.slice(1)
    line = line
      .replaceAll(`:${capitalized}`, value.charAt(0).toUpperCase() + value.slice(1))
      .replaceAll(`:${name.toUpperCase()}`, value.toUpperCase())
      .replaceAll(`:${name}`, value)
  }
  return line
}
