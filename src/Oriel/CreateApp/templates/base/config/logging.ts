import { dirname, join } from 'node:path'
import { env } from '@orieljs/framework'

const basePath = dirname(import.meta.dirname)
const path = join(basePath, 'storage/logs/oriel.log')
const level = env('LOG_LEVEL', 'debug')

export default {
  default: env('LOG_CHANNEL', 'stack'),
  channels: {
    stack: { driver: 'stack', channels: String(env('LOG_STACK', 'single')).split(',') },
    single: { driver: 'single', path, level },
    daily: { driver: 'daily', path, level, days: Number(env('LOG_DAILY_DAYS', 14)) },
    stderr: { driver: 'stderr', level },
    mail: { driver: 'single', path: join(basePath, 'storage/logs/mail.log'), level },
    null: { driver: 'null' },
  },
}
