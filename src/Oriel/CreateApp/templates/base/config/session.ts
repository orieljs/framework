import { dirname, join } from 'node:path'
import { env, Str } from '@orieljs/framework'

const basePath = dirname(import.meta.dirname)

export default {
  driver: env('SESSION_DRIVER', 'database'),
  lifetime: Number(env('SESSION_LIFETIME', 120)),
  expire_on_close: false,
  encrypt: false,
  files: join(basePath, 'storage/framework/sessions'),
  connection: env('SESSION_CONNECTION'),
  table: 'sessions',
  lottery: [2, 100],
  cookie: env('SESSION_COOKIE', Str.slug(String(env('APP_NAME', 'oriel')), '_') + '_session'),
  path: '/',
  domain: env('SESSION_DOMAIN', null),
  secure: env('SESSION_SECURE_COOKIE', null),
  http_only: true,
  same_site: 'lax',
}
