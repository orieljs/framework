import { restoreValue, type Encoded } from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { expect, test } from 'vitest'

test('a __proto__ key in a payload does not change the restored object prototype', async () => {
  const restored = (await restoreValue(JSON.parse('{"__proto__": {"polluted": true}, "a": 1}') as Encoded, new ClassRegistry())) as Record<string, unknown>
  expect(Object.getPrototypeOf(restored)).toBe(Object.prototype)
  expect(restored.polluted).toBeUndefined()
  expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  expect(restored.a).toBe(1)
})
