// The test passes the channel and the file through the environment, so each run writes to its own temporary file.
const path = process.env.EXIT_LOG_PATH ?? ''

export default {
  default: process.env.EXIT_LOG_CHANNEL ?? 'single',
  channels: {
    single: { driver: 'single', path, level: 'debug' },
    daily: { driver: 'daily', path, level: 'debug', days: 1 },
    stderr: { driver: 'stderr', level: 'debug' },
  },
}
