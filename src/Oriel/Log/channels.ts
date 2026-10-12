import pino from 'pino'
import type { LogLevel } from '@orieljs/contracts'
import { DailyRotatingStream } from './DailyRotatingStream'
import { destinationCloser, writableCloser } from './flush'
import { assertLogLevel } from './levels'
import { PinoLogger } from './PinoLogger'
import { reportLogWriteFailure } from './writeFailure'

/** Pino passes everything through; `BaseLogger` already filtered by the channel's own minimum level. */
const PINO_OPTIONS = { level: 'debug' } as const

/** The `single` channel: everything appended to one file, e.g. `storage/logs/oriel.log`. */
export function createSingleChannel(path: string, minimumLevel: LogLevel = 'debug'): PinoLogger {
  assertLogLevel(minimumLevel) // before opening the file, so a rejected channel leaves nothing open
  const destination = pino.destination({ dest: path, mkdir: true, sync: false })
  // Without a listener, an I/O error on the destination (EACCES, ENOTDIR, disk full, ...) is re-emitted as an
  // unhandled 'error' event and takes the process down.
  destination.on('error', (error: Error) => reportLogWriteFailure(path, error))
  return new PinoLogger(pino(PINO_OPTIONS, destination), minimumLevel, destinationCloser(destination))
}

/** The `daily` channel: one file per day under the same directory, pruned after `days`. */
export function createDailyChannel(path: string, days = 14, minimumLevel: LogLevel = 'debug', now?: () => Date): PinoLogger {
  assertLogLevel(minimumLevel)
  const stream = new DailyRotatingStream(path, days, now)
  return new PinoLogger(pino(PINO_OPTIONS, stream), minimumLevel, writableCloser(stream))
}

/** The `stderr` channel. */
export function createStderrChannel(minimumLevel: LogLevel = 'debug'): PinoLogger {
  assertLogLevel(minimumLevel)
  const destination = pino.destination({ dest: 2, sync: false })
  // Nowhere left to report a failure writing to stderr itself, so it's swallowed rather than crashing the process.
  destination.on('error', () => {})
  return new PinoLogger(pino(PINO_OPTIONS, destination), minimumLevel, destinationCloser(destination))
}
