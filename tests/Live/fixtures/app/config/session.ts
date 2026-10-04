import { env } from '@orieljs/framework'

export default {
  driver: env('SESSION_DRIVER', 'array'),
  lifetime: 120,
  cookie: 'oriel_session',
}
