import { env } from '@orieljs/framework'

export default {
  name: env('APP_NAME', 'Oriel'),
  env: env('APP_ENV', 'production'),
  debug: env('APP_DEBUG', false),
  url: env('APP_URL', 'http://localhost'),
  timezone: 'UTC',
  locale: env('APP_LOCALE', 'en'),
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
  previous_keys: String(env('APP_PREVIOUS_KEYS', '')).split(',').filter(Boolean),
}
