import { ConfigRepository } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { QueueManager, RedisQueue } from '@orieljs/queue'
import { importOptional } from '@orieljs/support'
import { describe, expect, test, vi } from 'vitest'
import { makeContainer } from './support/fixtures'

vi.mock('@orieljs/support', async (original) => {
  const actual = await original<typeof import('@orieljs/support')>()
  return {
    ...actual,
    // ioredis and nodemailer are missing; anything else loads as usual.
    importOptional: vi.fn(async (packageName: string, neededFor: string, load: () => Promise<unknown>) => {
      if (packageName === 'ioredis' || packageName === 'nodemailer') throw new actual.MissingPackageError(packageName, neededFor, `npm install ${packageName}`)
      return load()
    }),
  }
})

describe('a redis queue connection without ioredis', () => {
  test('a redis queue connection without ioredis says to install it', async () => {
    const { container } = makeContainer()
    container.instance(ConfigRepository, new Repository({ queue: { default: 'redis', connections: { redis: { driver: 'redis', url: 'redis://127.0.0.1:6399' } } } }))
    const queue = new QueueManager(container).connection()
    await expect(queue.size()).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'ioredis', neededFor: 'The redis queue connection' })
  })

  test('a prebuilt client imports nothing', async () => {
    vi.mocked(importOptional).mockClear()
    const { container } = makeContainer()
    const client = { eval: async () => 3 }
    const queue = new RedisQueue(container, () => client as never)
    expect(await queue.size()).toBe(3)
    expect(importOptional).not.toHaveBeenCalled()
  })
})
