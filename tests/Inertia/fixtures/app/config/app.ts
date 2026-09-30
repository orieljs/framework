import { env } from '@orieljs/framework'

export default {
  name: 'Oriel',
  env: env('APP_ENV', 'production'),
  debug: false,
  url: 'http://localhost',
  timezone: 'UTC',
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
}
