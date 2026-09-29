import { ConfigRepository, Hasher } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { ArgonHasher, Hash, HashManager, HashingServiceProvider, bcrypt } from '@orieljs/hashing'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

async function boot(hashing: Record<string, unknown>) {
  const app = new Application('/tmp/oriel-hashing-test')
  app.instance(ConfigRepository, new Repository({ hashing }))
  await app.register(HashingServiceProvider)
  await app.boot()
  return app
}

test('binds a HashManager singleton and merges Laravel 11 hashing defaults', async () => {
  const app = await boot({})
  expect(app.make(Hasher)).toBeInstanceOf(HashManager)
  expect(app.make(Hasher)).toBe(app.make(Hasher))
  const config = app.make(ConfigRepository)
  expect(config.get('hashing.driver')).toBe('bcrypt')
  expect(config.get('hashing.bcrypt')).toEqual({ rounds: 12, verify: true })
  expect(config.get('hashing.argon')).toEqual({ memory: 65536, threads: 1, time: 4, verify: true })
  expect(config.get('hashing.rehash_on_login')).toBe(true)
})

test('the Hash facade and bcrypt() helper hash through the bound manager', async () => {
  const app = await boot({ driver: 'argon2id', bcrypt: { rounds: 4 }, argon: { memory: 1024, time: 2, threads: 1 } })
  await app.run(async () => {
    const hashed = await Hash.make('secret')
    expect(hashed).toMatch(/^\$argon2id\$/)
    expect(await Hash.check('secret', hashed)).toBe(true)
    expect(Hash.driver('argon')).toBeInstanceOf(ArgonHasher)
    expect(Hash.isHashed(hashed)).toBe(true)
    const b = await bcrypt('secret')
    expect(b).toMatch(/^\$2y\$04\$/)
    expect(await Hash.driver('bcrypt').check('secret', b)).toBe(true)
  })
})
