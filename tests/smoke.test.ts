import { expect, test } from 'vitest'

test('runs on a supported runtime', () => {
  const major = Number(process.versions.node.split('.')[0])
  expect(major).toBeGreaterThanOrEqual(22)
})
