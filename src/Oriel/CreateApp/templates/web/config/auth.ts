import { env } from '@orieljs/framework'
import { User } from '../app/Models/User'

export default {
  defaults: { guard: env('AUTH_GUARD', 'web'), passwords: env('AUTH_PASSWORD_BROKER', 'users') },
  guards: {
    web: { driver: 'session', provider: 'users' },
    token: { driver: 'token', provider: 'users', expiration: null },
  },
  providers: { users: { driver: 'eloquent', model: User } },
  passwords: { users: { provider: 'users', table: 'password_reset_tokens', expire: 60, throttle: 60 } },
  password_timeout: 10800,
  two_factor: { enabled: true, methods: ['app'] },
}
