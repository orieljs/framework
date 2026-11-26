import { ConfigRepository } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { CacheManager } from '@orieljs/cache'
import { importOptional } from '@orieljs/support'
import { describe, expect, test, vi } from 'vitest'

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

const manager = (redis: Record<string, unknown>) => {
  const container = new Container()
  container.instance(ConfigRepository, new Repository({ cache: { default: 'redis', stores: { redis: { driver: 'redis', ...redis } } } }))
  return new CacheManager(container)
}

describe('a redis cache store without ioredis', () => {
  test('a redis cache store without ioredis says to install it', async () => {
    const store = manager({ url: 'redis://127.0.0.1:6399' }).store()
    await expect(store.get('a')).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'ioredis', neededFor: 'The redis cache store' })
    await expect(store.lock('l', 5).get()).rejects.toMatchObject({ packageName: 'ioredis' })
  })

  test('a prebuilt client imports nothing', async () => {
    vi.mocked(importOptional).mockClear()
    const client = { get: async () => JSON.stringify('from the client'), status: 'ready' }
    expect(await manager({ client }).store().get('a')).toBe('from the client')
    expect(importOptional).not.toHaveBeenCalled()
  })
})
