// Each run writes to its own temporary file.
export default {
  default: 'single',
  channels: { single: { driver: 'single', path: process.env.SHUTDOWN_LOG ?? '', level: 'debug' } },
}
