import { NullLogger } from '@orieljs/log'
import { expect, test } from 'vitest'

test('the null channel discards every entry, at every level', () => {
  const logger = new NullLogger()
  expect(() => {
    logger.emergency('x')
    logger.error('y', { a: 1 })
    logger.debug('z')
    logger.withContext({ a: 1 }).info('w')
  }).not.toThrow()
})
