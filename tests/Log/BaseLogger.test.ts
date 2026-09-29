import type { ErrorKind, LogLevel, OrielError } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BaseLogger, InvalidLogLevelError } from '@orieljs/log'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

// Log context outside any request scope is a shared, process-wide bucket (see the last test below), so every
// test gets its own root container "identity" here (exactly what Application.setInstance() gives a real app at
// boot) to keep tests independent of each other and of run order.
beforeEach(() => Container.setInstance(new Container()))
afterEach(() => Container.setInstance(undefined))

class RecordingLogger extends BaseLogger {
  readonly entries: Array<{ level: LogLevel; message: string; context: Record<string, unknown> }> = []
  protected write(level: LogLevel, message: string, context: Record<string, unknown>): void {
    this.entries.push({ level, message, context })
  }
}

describe('level filtering', () => {
  test('only writes entries that meet the configured minimum level', () => {
    const logger = new RecordingLogger('warning')
    logger.debug('too quiet')
    logger.info('still too quiet')
    logger.warning('loud enough')
    logger.error('also loud enough')
    expect(logger.entries.map((e) => e.message)).toEqual(['loud enough', 'also loud enough'])
  })

  test('every RFC 5424 level method logs at its own level', () => {
    const logger = new RecordingLogger('debug')
    logger.emergency('a')
    logger.alert('b')
    logger.critical('c')
    logger.error('d')
    logger.warning('e')
    logger.notice('f')
    logger.info('g')
    logger.debug('h')
    expect(logger.entries.map((e) => e.level)).toEqual(['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'])
  })

  test('an unknown minimum level throws InvalidLogLevelError instead of silently dropping every entry', () => {
    let error: unknown
    try {
      new RecordingLogger('warn' as LogLevel)
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(InvalidLogLevelError)
    const invalid = error as InvalidLogLevelError
    expect(invalid.kind).toBe('Server')
    expect(invalid.level).toBe('warn')
    expect(invalid.message).toBe('Invalid log level [warn].')
    expect('status' in invalid).toBe(false)
  })

  test('log() dispatches to the given level', () => {
    const logger = new RecordingLogger('debug')
    logger.log('notice', 'via log()')
    expect(logger.entries).toEqual([{ level: 'notice', message: 'via log()', context: {} }])
  })
})

describe('error serialization', () => {
  test('Error values in context are expanded to { name, message, stack }, siblings untouched', () => {
    const logger = new RecordingLogger('debug')
    const exception = new TypeError('bad thing')
    logger.error('db down', { exception, extra: 1 })
    const [entry] = logger.entries
    expect(entry!.context.extra).toBe(1)
    expect(entry!.context.exception).toEqual({ name: 'TypeError', message: 'bad thing', stack: exception.stack })
  })

  test('an OrielError (kind: Server, extra properties) serializes to the same { name, message, stack } shape', () => {
    // This is exactly the shape Http's ErrorHandler reports for 'Server' errors and any non-Oriel error:
    // container.make(LogManager).error(message, { exception: error }), whatever `kind`/`status` the error
    // carries. Serialization doesn't special-case OrielError: any Error works, and extra own
    // properties like `kind`/`status` are dropped, same as a plain Error's would be.
    class UnknownDiskError extends Error implements OrielError {
      readonly kind: ErrorKind = 'Server'
      constructor(readonly disk: string) {
        super(`Disk [${disk}] is not defined in config('filesystems.disks').`)
        this.name = 'UnknownDiskError'
      }
    }
    const logger = new RecordingLogger('debug')
    const exception = new UnknownDiskError('s3')
    logger.error('storage failed', { exception })
    const [entry] = logger.entries
    expect(entry!.context.exception).toEqual({
      name: 'UnknownDiskError',
      message: "Disk [s3] is not defined in config('filesystems.disks').",
      stack: exception.stack,
    })
  })
})

describe('error serialization of shared context', () => {
  test('an Error set via withContext() is serialized like one passed per call', () => {
    const logger = new RecordingLogger('debug')
    const exception = new RangeError('from shared context')
    logger.withContext({ exception })
    logger.info('msg')
    expect(logger.entries[0]!.context.exception).toEqual({ name: 'RangeError', message: 'from shared context', stack: exception.stack })
  })
})

describe('withContext(): scoped to the current request, never leaking to concurrent ones', () => {
  test('withContext() merges into every later entry in the same scope', () => {
    const logger = new RecordingLogger('debug')
    logger.withContext({ requestId: 'r1' })
    logger.info('first')
    logger.withContext({ userId: 42 })
    logger.info('second')
    expect(logger.entries[0]!.context).toEqual({ requestId: 'r1' })
    expect(logger.entries[1]!.context).toEqual({ requestId: 'r1', userId: 42 })
  })

  test('withContext() returns the same logger instance, for chaining', () => {
    const logger = new RecordingLogger('debug')
    expect(logger.withContext({ a: 1 })).toBe(logger)
  })

  test('explicit context passed to a log call wins over shared context on key collision', () => {
    const logger = new RecordingLogger('debug')
    logger.withContext({ userId: 1 })
    logger.info('msg', { userId: 2 })
    expect(logger.entries[0]!.context.userId).toBe(2)
  })

  test('two concurrent request scopes never see each other\'s context', async () => {
    const root = new Container()
    const logger = new RecordingLogger('debug')

    const runRequest = (scopeId: string, delayMs: number) => {
      const scope = root.createScope()
      return scope.run(async () => {
        logger.withContext({ scopeId })
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        logger.info(`from ${scopeId}`)
      })
    }

    await Promise.all([runRequest('A', 10), runRequest('B', 0)])

    const fromA = logger.entries.find((e) => e.message === 'from A')
    const fromB = logger.entries.find((e) => e.message === 'from B')
    expect(fromA!.context).toEqual({ scopeId: 'A' })
    expect(fromB!.context).toEqual({ scopeId: 'B' })
  })

  test('context added outside any scope is shared (no request boundary to isolate it)', () => {
    const logger = new RecordingLogger('debug')
    logger.withContext({ boot: true })
    logger.info('during boot')
    expect(logger.entries[0]!.context).toEqual({ boot: true })
  })
})
