import type { Hasher } from '@orieljs/contracts'
import { ArgonHasher, type ArgonOptions } from './ArgonHasher'
import { BcryptHasher, type BcryptOptions } from './BcryptHasher'
import { hashInfo, type HashInfo } from './info'

export interface HashingConfig {
  driver?: string
  bcrypt?: BcryptOptions
  argon?: ArgonOptions
  rehash_on_login?: boolean
}

export type HasherFactory = (config: HashingConfig) => Hasher

/** Laravel's HashManager: the `Hasher` binding. Delegates to the default driver (config('hashing.driver')). */
export class HashManager implements Hasher {
  readonly #drivers = new Map<string, Hasher>()
  readonly #custom = new Map<string, HasherFactory>()

  /** `config` is read lazily, each time a driver is first created. */
  constructor(private readonly config: () => HashingConfig) {}

  driver(name?: string): Hasher {
    const driver = name ?? this.getDefaultDriver()
    let hasher = this.#drivers.get(driver)
    if (hasher === undefined) {
      hasher = this.#create(driver)
      this.#drivers.set(driver, hasher)
    }
    return hasher
  }

  /** Register a custom driver: Hash.extend('sha', (config) => new ShaHasher()). */
  extend(driver: string, factory: HasherFactory): this {
    this.#custom.set(driver, factory)
    this.#drivers.delete(driver)
    return this
  }

  getDefaultDriver(): string {
    return this.config().driver ?? 'bcrypt'
  }

  make(value: string): Promise<string> {
    return this.driver().make(value)
  }

  check(value: string, hashed: string): Promise<boolean> {
    return this.driver().check(value, hashed)
  }

  needsRehash(hashed: string): boolean {
    return this.driver().needsRehash(hashed)
  }

  info(hashed: string): HashInfo {
    return this.driver().info(hashed)
  }

  /** The default driver's verifyConfiguration(), or `!needsRehash()` for a driver without one. */
  verifyConfiguration(hashed: string): boolean {
    const driver = this.driver()
    return typeof driver.verifyConfiguration === 'function' ? driver.verifyConfiguration(hashed) : !driver.needsRehash(hashed)
  }

  /** Whether the value is already a bcrypt or argon2 hash (Laravel's Hash::isHashed). */
  isHashed(value: string): boolean {
    return hashInfo(value).algorithm !== 'unknown'
  }

  #create(driver: string): Hasher {
    const config = this.config()
    const custom = this.#custom.get(driver)
    if (custom !== undefined) return custom(config)
    if (driver === 'bcrypt') return new BcryptHasher(config.bcrypt)
    if (driver === 'argon') return new ArgonHasher(config.argon, 'argon2i')
    if (driver === 'argon2id') return new ArgonHasher(config.argon, 'argon2id')
    throw new Error(`Driver [${driver}] not supported.`)
  }
}
