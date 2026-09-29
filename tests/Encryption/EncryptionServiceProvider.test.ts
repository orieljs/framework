import { ConfigRepository, ConsoleKernel, Encrypter as EncrypterToken, type ClosureCommand } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Crypt, Encrypter, EncryptionServiceProvider, MissingAppKeyError, decrypt, encrypt } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const KEY = `base64:${Buffer.alloc(32, 3).toString('base64')}`
const OLD = `base64:${Buffer.alloc(32, 4).toString('base64')}`

async function boot(app: Record<string, unknown>, kernel?: ConsoleKernel) {
  const application = new Application('/tmp/oriel-encryption-test')
  application.instance(ConfigRepository, new Repository({ app }))
  if (kernel !== undefined) application.instance(ConsoleKernel, kernel)
  await application.register(EncryptionServiceProvider)
  await application.boot()
  return application
}

test('binds a singleton Encrypter from app.key and merges the cipher default', async () => {
  const app = await boot({ key: KEY })
  const encrypter = app.make(EncrypterToken)
  expect(encrypter).toBeInstanceOf(Encrypter)
  expect(app.make(EncrypterToken)).toBe(encrypter)
  expect(encrypter.getKey()).toEqual(new Uint8Array(32).fill(3))
  expect(app.make(ConfigRepository).get('app.cipher')).toBe('AES-256-GCM')
  expect(app.make(EncrypterToken).decrypt(new Encrypter(new Uint8Array(32).fill(3), 'aes-256-gcm').encrypt('gcm'))).toBe('gcm')
  expect(app.make(ConfigRepository).get('app.previous_keys')).toEqual([])
})

test('app.cipher and app.previous_keys (array or comma list) are honoured', async () => {
  const legacy = new Encrypter(new Uint8Array(32).fill(4), 'aes-256-cbc').encrypt('old')
  for (const previous of [[OLD], ` ${OLD} ,`]) {
    const app = await boot({ key: KEY, cipher: 'AES-256-CBC', previous_keys: previous })
    expect(app.make(EncrypterToken).decrypt(legacy)).toBe('old')
    Container.setInstance(undefined)
  }
})

test('a missing key throws when the Encrypter is resolved', async () => {
  const app = await boot({})
  expect(() => app.make(EncrypterToken)).toThrow(MissingAppKeyError)
})

test('the Crypt facade and the encrypt/decrypt helpers use the bound Encrypter', async () => {
  const app = await boot({ key: KEY })
  app.run(() => {
    expect(decrypt(encrypt({ a: 1 }))).toEqual({ a: 1 })
    expect(Crypt.decryptString(encrypt('raw', false))).toBe('raw')
    expect(app.make(EncrypterToken).decrypt(Crypt.encrypt([1, 2]))).toEqual([1, 2])
  })
})

test('boot() registers key:generate when a ConsoleKernel is bound, and is a no-op otherwise', async () => {
  const signatures: string[] = []
  const purposes: string[] = []
  const kernel = {
    command(signature: string) {
      signatures.push(signature)
      return {
        signature,
        description: '',
        handle: () => 0,
        purpose(description: string) {
          purposes.push(description)
          return this
        },
      } as unknown as ClosureCommand
    },
  } as unknown as ConsoleKernel
  await boot({ key: KEY }, kernel)
  expect(signatures).toEqual([expect.stringMatching(/^key:generate \{--show/)])
  expect(purposes).toEqual(['Set the application key'])
  await expect(boot({ key: KEY })).resolves.toBeInstanceOf(Application)
})
