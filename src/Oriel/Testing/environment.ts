/**
 * Laravel's phpunit.xml <env> block. Applied before every test's application is created; variables that are
 * already set (the shell, CI, vitest.config) win, like phpunit's non-forced <env>.
 */
export const TESTING_ENVIRONMENT: Readonly<Record<string, string>> = Object.freeze({
  APP_ENV: 'testing',
  BCRYPT_ROUNDS: '4',
  CACHE_STORE: 'array',
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: ':memory:',
  MAIL_MAILER: 'array',
  QUEUE_CONNECTION: 'sync',
  SESSION_DRIVER: 'array',
})

export function applyEnvironment(values: Record<string, string>, env: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(values)) env[key] ??= value
}

/** Copies plain objects and arrays; class instances, functions and other values are kept by reference. */
export function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => clonePlain(item)) as T
  if (typeof value === 'object' && value !== null) {
    const proto = Object.getPrototypeOf(value) as unknown
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clonePlain(item)])) as T
  }
  return value
}
