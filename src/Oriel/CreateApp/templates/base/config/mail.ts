import { env } from '@orieljs/framework'

export default {
  default: env('MAIL_MAILER', 'log'),
  mailers: {
    smtp: {
      transport: 'smtp',
      host: env('MAIL_HOST', '127.0.0.1'),
      port: Number(env('MAIL_PORT', 2525)),
      // 'ssl' for TLS from the start, 'tls' to require STARTTLS; unset, port 465 uses TLS and others STARTTLS when offered.
      encryption: env('MAIL_ENCRYPTION'),
      username: env('MAIL_USERNAME'),
      password: env('MAIL_PASSWORD'),
    },
    log: { transport: 'log', channel: env('MAIL_LOG_CHANNEL') },
    array: { transport: 'array' },
    failover: { transport: 'failover', mailers: ['smtp', 'log'] },
  },
  from: { address: env('MAIL_FROM_ADDRESS', 'hello@example.com'), name: env('MAIL_FROM_NAME', 'Oriel') },
}
