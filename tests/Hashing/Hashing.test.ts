import { ArgonHasher, BcryptHasher, HashAlgorithmError, HashManager, hashInfo, passwordVerify } from '@orieljs/hashing'
import { describe, expect, test } from 'vitest'

/** Produced by PHP 8.4's password_hash() (what Laravel stores). */
const PHP_BCRYPT = '$2y$04$Y.28TVBNUlY9GBqtH97dq.nxNrkjXTOsDQ3IsT4EOUat8aIFik0QG'
const LARAVEL_COST_10 = '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi'
const PHP_ARGON2ID = '$argon2id$v=19$m=1024,t=2,p=1$ZWRnZ0pBUC9VSlBNck8vaw$vmpsVagTSs/YvDI/2nVDs0w/ZDUdhcC1JnQ7eCBk/n4'

const fastArgon = { memory: 1024, time: 2, threads: 1 }

describe('bcrypt', () => {
  test('verifyConfiguration() keeps a cost up to the configured one, as Laravel', () => {
    expect(new BcryptHasher({ rounds: 12 }).verifyConfiguration(LARAVEL_COST_10)).toBe(true)
    expect(new BcryptHasher({ rounds: 10 }).verifyConfiguration(LARAVEL_COST_10)).toBe(true)
    expect(new BcryptHasher({ rounds: 9 }).verifyConfiguration(LARAVEL_COST_10)).toBe(false)
    expect(new BcryptHasher({ rounds: 12 }).verifyConfiguration(PHP_ARGON2ID)).toBe(false)
  })

  const hasher = new BcryptHasher({ rounds: 4 })

  test('make() produces a $2y$ hash with the configured cost that check() accepts', async () => {
    const hashed = await hasher.make('secret')
    expect(hashed).toMatch(/^\$2y\$04\$/)
    expect(await hasher.check('secret', hashed)).toBe(true)
    expect(await hasher.check('wrong', hashed)).toBe(false)
    expect(await hasher.make('secret')).not.toBe(hashed)
  })

  test('verifies hashes produced by PHP / Laravel', async () => {
    expect(await hasher.check('secret', PHP_BCRYPT)).toBe(true)
  })

  test('an empty hash never matches', async () => {
    expect(await hasher.check('secret', '')).toBe(false)
  })

  test('with verify on, a hash of another algorithm throws; with verify off it is checked anyway', async () => {
    await expect(hasher.check('secret', PHP_ARGON2ID)).rejects.toThrow(HashAlgorithmError)
    await expect(hasher.check('secret', PHP_ARGON2ID)).rejects.toThrow('This password does not use the Bcrypt algorithm.')
    await expect(hasher.check('secret', PHP_ARGON2ID)).rejects.toMatchObject({ kind: 'Server', status: 500 })
    expect(await new BcryptHasher({ rounds: 4, verify: false }).check('secret', PHP_ARGON2ID)).toBe(true)
  })

  test('needsRehash() when the cost or the algorithm differs', async () => {
    const hashed = await hasher.make('secret')
    expect(hasher.needsRehash(hashed)).toBe(false)
    expect(new BcryptHasher({ rounds: 5 }).needsRehash(hashed)).toBe(true)
    expect(hasher.needsRehash(hashed, { rounds: 6 })).toBe(true)
    expect(hasher.needsRehash(PHP_ARGON2ID)).toBe(true)
  })

  test('make() accepts a per-call rounds option', async () => {
    expect(await hasher.make('x', { rounds: 5 })).toMatch(/^\$2y\$05\$/)
  })

  test('coerces a numeric-string rounds option (env() returns strings) and rejects a non-numeric one', async () => {
    const stringy = new BcryptHasher({ rounds: '4' as unknown as number })
    const hashed = await stringy.make('secret')
    expect(hashed).toMatch(/^\$2y\$04\$/)
    expect(stringy.needsRehash(hashed, { rounds: '4' as unknown as number })).toBe(false)
    expect(() => new BcryptHasher({ rounds: 'BCRYPT_ROUNDS' as unknown as number })).toThrow(
      'Invalid hashing configuration: [hashing.bcrypt.rounds] must be a number, got "BCRYPT_ROUNDS".',
    )
    await expect(hasher.make('secret', { rounds: 'bad' as unknown as number })).rejects.toThrow(/must be a number/)
  })
})

describe('argon', () => {
  test('verifyConfiguration() keeps memory, time and threads up to the configured ones', () => {
    expect(new ArgonHasher({ memory: 1024, time: 2, threads: 1 }, 'argon2id').verifyConfiguration(PHP_ARGON2ID)).toBe(true)
    expect(new ArgonHasher({ memory: 65536, time: 4, threads: 2 }, 'argon2id').verifyConfiguration(PHP_ARGON2ID)).toBe(true)
    expect(new ArgonHasher({ memory: 512, time: 2, threads: 1 }, 'argon2id').verifyConfiguration(PHP_ARGON2ID)).toBe(false)
    expect(new ArgonHasher({ memory: 1024, time: 2, threads: 1 }, 'argon2i').verifyConfiguration(PHP_ARGON2ID)).toBe(false)
  })

  test('argon2id: make, check, verify PHP hashes, needsRehash on changed options', async () => {
    const hasher = new ArgonHasher(fastArgon, 'argon2id')
    const hashed = await hasher.make('secret')
    expect(hashed).toMatch(/^\$argon2id\$v=19\$m=1024,t=2,p=1\$/)
    expect(await hasher.check('secret', hashed)).toBe(true)
    expect(await hasher.check('wrong', hashed)).toBe(false)
    expect(await hasher.check('secret', PHP_ARGON2ID)).toBe(true)
    expect(hasher.needsRehash(hashed)).toBe(false)
    expect(new ArgonHasher({ ...fastArgon, time: 3 }, 'argon2id').needsRehash(hashed)).toBe(true)
    expect(new ArgonHasher(fastArgon, 'argon2i').needsRehash(hashed)).toBe(true)
  })

  test('argon (argon2i) refuses argon2id and bcrypt hashes when verify is on', async () => {
    const hasher = new ArgonHasher(fastArgon)
    const hashed = await hasher.make('secret')
    expect(hashed).toMatch(/^\$argon2i\$/)
    expect(await hasher.check('secret', hashed)).toBe(true)
    await expect(hasher.check('secret', PHP_ARGON2ID)).rejects.toThrow('This password does not use the Argon2i algorithm.')
    await expect(new ArgonHasher(fastArgon, 'argon2id').check('secret', PHP_BCRYPT)).rejects.toThrow(
      'This password does not use the Argon2id algorithm.',
    )
  })

  test('coerces numeric-string memory/time/threads options and rejects a non-numeric one', async () => {
    const stringy = new ArgonHasher({ memory: '1024', time: '2', threads: '1' } as unknown as typeof fastArgon, 'argon2id')
    const hashed = await stringy.make('secret')
    expect(hashed).toMatch(/^\$argon2id\$v=19\$m=1024,t=2,p=1\$/)
    expect(() => new ArgonHasher({ memory: 'lots' } as unknown as typeof fastArgon)).toThrow(
      'Invalid hashing configuration: [hashing.argon.memory] must be a number, got "lots".',
    )
    expect(() => new ArgonHasher(fastArgon).make('secret', { time: 'soon' as unknown as number })).toThrow(/must be a number/)
  })
})

describe('info and verify helpers', () => {
  test('hashInfo() mirrors password_get_info()', () => {
    expect(hashInfo(PHP_BCRYPT)).toEqual({ algorithm: 'bcrypt', options: { cost: 4 } })
    expect(hashInfo(PHP_ARGON2ID)).toEqual({ algorithm: 'argon2id', options: { memory_cost: 1024, time_cost: 2, threads: 1 } })
    expect(hashInfo('plain')).toEqual({ algorithm: 'unknown', options: {} })
  })

  test('passwordVerify() handles any known algorithm and rejects garbage without throwing', async () => {
    expect(await passwordVerify('secret', PHP_BCRYPT)).toBe(true)
    expect(await passwordVerify('secret', PHP_ARGON2ID)).toBe(true)
    expect(await passwordVerify('secret', 'secret')).toBe(false)
    expect(await passwordVerify('secret', '$argon2id$v=19$m=1,t=1,p=1$bad$bad')).toBe(false)
  })
})

describe('HashManager', () => {
  test('verifyConfiguration() asks the default driver, or falls back to needsRehash()', () => {
    expect(new HashManager(() => ({ driver: 'bcrypt', bcrypt: { rounds: 12 } })).verifyConfiguration(LARAVEL_COST_10)).toBe(true)
    const legacy = new HashManager(() => ({ driver: 'legacy' })).extend('legacy', () => ({
      make: async (value: string) => value,
      check: async () => true,
      needsRehash: () => true,
      info: (hashed: string) => hashInfo(hashed),
    }))
    expect(legacy.verifyConfiguration(LARAVEL_COST_10)).toBe(false)
  })

  test('delegates to the configured default driver and caches drivers', async () => {
    const manager = new HashManager(() => ({ driver: 'argon2id', argon: fastArgon }))
    const hashed = await manager.make('secret')
    expect(manager.info(hashed).algorithm).toBe('argon2id')
    expect(await manager.check('secret', hashed)).toBe(true)
    expect(manager.needsRehash(hashed)).toBe(false)
    expect(manager.driver()).toBe(manager.driver('argon2id'))
    expect(manager.getDefaultDriver()).toBe('argon2id')
  })

  test('defaults to bcrypt, supports argon, extend() and isHashed()', async () => {
    const manager = new HashManager(() => ({ bcrypt: { rounds: 4 }, argon: fastArgon }))
    expect(manager.getDefaultDriver()).toBe('bcrypt')
    expect(manager.driver()).toBeInstanceOf(BcryptHasher)
    expect((manager.driver('argon') as ArgonHasher).algorithm).toBe('argon2i')
    manager.extend('plain', () => ({
      make: async (v: string) => `plain:${v}`,
      check: async (v: string, h: string) => h === `plain:${v}`,
      needsRehash: () => false,
      info: () => ({ algorithm: 'plain', options: {} }),
    }))
    expect(await manager.driver('plain').make('x')).toBe('plain:x')
    expect(manager.isHashed(PHP_BCRYPT)).toBe(true)
    expect(manager.isHashed('secret')).toBe(false)
    expect(() => manager.driver('md5')).toThrow('Driver [md5] not supported.')
  })
})
