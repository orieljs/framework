import { env } from '@orieljs/config'

export default {
  name: env('APP_NAME', 'Oriel'),
  env: env('APP_ENV', 'production'),
  debug: env('APP_DEBUG', false),
  key: env('APP_KEY'),
}
