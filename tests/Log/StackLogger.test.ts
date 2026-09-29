import type { Logger, LogLevel } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BaseLogger, StackLogger } from '@orieljs/log'
import { afterEach, beforeEach, expect, test } from 'vitest'

beforeEach(() => Container.setInstance(new Container()))
afterEach(() => Container.setInstance(undefined))

/** Unlike SpyLogger below, this actually applies the current scope's context, like a real channel would. */
class RecordingLogger extends BaseLogger {
  readonly entries: Array<{ level: LogLevel; message: string; context: Record<string, unknown> }> = []
  protected write(level: LogLevel, message: string, context: Record<string, unknown>): void {
    this.entries.push({ level, message, context })
  }
}

class SpyLogger implements Logger {
  readonly entries: Array<{ level: LogLevel; message: string; context?: Record<string, unknown> }> = []
  log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    this.entries.push({ level, message, context })
  }
  emergency(m: string, c?: Record<string, unknown>) {
    this.log('emergency', m, c)
  }
  alert(m: string, c?: Record<string, unknown>) {
    this.log('alert', m, c)
  }
  critical(m: string, c?: Record<string, unknown>) {
    this.log('critical', m, c)
  }
  error(m: string, c?: Record<string, unknown>) {
    this.log('error', m, c)
  }
  warning(m: string, c?: Record<string, unknown>) {
    this.log('warning', m, c)
  }
  notice(m: string, c?: Record<string, unknown>) {
    this.log('notice', m, c)
  }
  info(m: string, c?: Record<string, unknown>) {
    this.log('info', m, c)
  }
  debug(m: string, c?: Record<string, unknown>) {
    this.log('debug', m, c)
  }
  withContext(): this {
    return this
  }
}

test('fans every entry out to each constituent channel', () => {
  const a = new SpyLogger()
  const b = new SpyLogger()
  const stack = new StackLogger([a, b])
  stack.error('boom', { code: 1 })
  expect(a.entries).toEqual([{ level: 'error', message: 'boom', context: { code: 1 } }])
  expect(b.entries).toEqual([{ level: 'error', message: 'boom', context: { code: 1 } }])
})

test('every RFC 5424 method reaches every channel at its own level', () => {
  const a = new SpyLogger()
  const stack = new StackLogger([a])
  stack.emergency('e')
  stack.alert('a')
  stack.critical('c')
  stack.warning('w')
  stack.notice('n')
  stack.info('i')
  stack.debug('d')
  expect(a.entries.map((e) => e.level)).toEqual(['emergency', 'alert', 'critical', 'warning', 'notice', 'info', 'debug'])
})

test('withContext() is scoped by the container, not the instance, so it affects every channel', () => {
  const a = new RecordingLogger()
  const stack = new StackLogger([a])
  stack.withContext({ requestId: 'r1' })
  a.info('after withContext')
  expect(a.entries[0]!.context).toEqual({ requestId: 'r1' })
})
