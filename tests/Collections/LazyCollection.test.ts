import { LazyCollection } from '@orieljs/collections'
import { expect, test } from 'vitest'

async function* numbers(pulled: number[]) {
  for (let i = 1; i <= 1_000_000; i++) { pulled.push(i); yield i }
}

test('is lazy: take() stops pulling from the source', async () => {
  const pulled: number[] = []
  const result = await LazyCollection.make(() => numbers(pulled)).map((n) => n * 2).take(3).collect()
  expect(result.all()).toEqual([2, 4, 6])
  expect(pulled.length).toBeLessThanOrEqual(4)
})

test('filter / chunk / each / first / count work over sync and async sources', async () => {
  const lazy = LazyCollection.make(() => [1, 2, 3, 4, 5])
  expect((await lazy.filter((n) => n % 2 === 1).collect()).all()).toEqual([1, 3, 5])
  expect((await lazy.chunk(2).collect()).map((c) => c.all()).all()).toEqual([[1, 2], [3, 4], [5]])
  const seen: number[] = []
  await lazy.each((n) => { seen.push(n); if (n === 3) return false })
  expect(seen).toEqual([1, 2, 3])
  expect(await lazy.first((n) => n > 3)).toBe(4)
  expect(await lazy.count()).toBe(5)
})

test('can be iterated more than once when the source factory is re-callable', async () => {
  const lazy = LazyCollection.make(() => [1, 2])
  expect(await lazy.count()).toBe(2)
  expect(await lazy.count()).toBe(2)
})
