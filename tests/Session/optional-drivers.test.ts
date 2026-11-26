import { ConfigRepository } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { SessionManager } from '@orieljs/session'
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

describe('a redis session driver without ioredis', () => {
  test('the redis session driver without ioredis says to install it', async () => {
    const container = new Container()
    container.instance(ConfigRepository, new Repository({ session: { driver: 'redis' }, database: { redis: { default: { url: 'redis://127.0.0.1:6399' } } } }))
    const handler = new SessionManager(container).handler('redis', container)
    await expect(handler.read('id')).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'ioredis', neededFor: 'The redis session driver' })
    await new SessionManager(container).disconnect()
  })
})
