import { PinoLogger } from '@orieljs/log'
import { expect, test } from 'vitest'

// The real pino type isn't imported here (this file lives under tests/, outside src/Oriel/Log's own
// node_modules), so the fake is cast through the constructor's own parameter type instead.
type PinoLike = ConstructorParameters<typeof PinoLogger>[0]

const fakePino = () => {
  const calls: Array<{ method: string; payload: unknown; message: string }> = []
  const make = (method: string) => (payload: unknown, message: string) => calls.push({ method, payload, message })
  return {
    calls,
    instance: { fatal: make('fatal'), error: make('error'), warn: make('warn'), info: make('info'), debug: make('debug') } as unknown as PinoLike,
  }
}

test('maps each RFC 5424 level onto a pino method, tagging the payload with the real level', () => {
  const { calls, instance } = fakePino()
  const logger = new PinoLogger(instance, 'debug')
  logger.emergency('e')
  logger.alert('a')
  logger.critical('c')
  logger.error('er')
  logger.warning('w')
  logger.notice('n')
  logger.info('i')
  logger.debug('d')

  expect(calls.map((c) => c.method)).toEqual(['fatal', 'fatal', 'fatal', 'error', 'warn', 'info', 'info', 'debug'])
  expect(calls.map((c) => (c.payload as { rfc5424Level: string }).rfc5424Level)).toEqual([
    'emergency',
    'alert',
    'critical',
    'error',
    'warning',
    'notice',
    'info',
    'debug',
  ])
})

test('respects the minimum level (inherited from BaseLogger)', () => {
  const { calls, instance } = fakePino()
  const logger = new PinoLogger(instance, 'error')
  logger.info('too quiet')
  logger.error('loud enough')
  expect(calls).toHaveLength(1)
  expect(calls[0]!.message).toBe('loud enough')
})

test('context ends up in the payload alongside rfc5424Level', () => {
  const { calls, instance } = fakePino()
  const logger = new PinoLogger(instance, 'debug')
  logger.info('msg', { userId: 7 })
  expect(calls[0]!.payload).toEqual({ userId: 7, rfc5424Level: 'info' })
})
