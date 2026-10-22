import { join } from 'node:path'
import { Factory, FileViewFinder } from '@orieljs/view'
import { expect, test } from 'vitest'

const root = join(import.meta.dirname, 'fixtures', 'views')

test('the factory hands out its finder, so tools can list the views it would find', () => {
  const finder = new FileViewFinder([root])
  const factory = new Factory(finder)
  factory.addNamespace('mail', join(import.meta.dirname, 'fixtures'))
  expect(factory.getFinder()).toBe(finder)
  expect(factory.getFinder().getPaths()).toEqual([root])
  expect(Object.keys(factory.getFinder().getHints())).toEqual(['mail'])
})
