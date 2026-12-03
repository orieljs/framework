import { hash, type Algorithm } from '@node-rs/argon2'
import type { Hasher } from '@orieljs/contracts'
import { coerceOption } from './coerce'
import { HashAlgorithmError } from './errors'
import { hashInfo, passwordVerify, type HashInfo } from './info'

export interface ArgonOptions {
  /** Memory cost in KiB (default 65536). */
  memory?: number
  /** Time cost / passes (default 4). */
  time?: number
  /** Parallelism (default 1). */
  threads?: number
  verify?: boolean
}

/** Laravel's ArgonHasher (`argon`, argon2i) and Argon2IdHasher (`argon2id`). */
export class ArgonHasher implements Hasher {
  readonly #memory: number
  readonly #time: number
  readonly #threads: number
  readonly #verify: boolean

  constructor(
    options: ArgonOptions = {},
    readonly algorithm: 'argon2i' | 'argon2id' = 'argon2i',
  ) {
    this.#memory = coerceOption('hashing.argon.memory', options.memory, 65536)
    this.#time = coerceOption('hashing.argon.time', options.time, 4)
    this.#threads = coerceOption('hashing.argon.threads', options.threads, 1)
    this.#verify = options.verify ?? true
  }

  make(value: string, options: Omit<ArgonOptions, 'verify'> = {}): Promise<string> {
    return hash(value, {
      // Algorithm is a const enum in @node-rs/argon2 (Argon2i = 1, Argon2id = 2); isolatedModules forbids reading it.
      algorithm: (this.algorithm === 'argon2id' ? 2 : 1) as Algorithm,
      memoryCost: coerceOption('hashing.argon.memory', options.memory, this.#memory),
      timeCost: coerceOption('hashing.argon.time', options.time, this.#time),
      parallelism: coerceOption('hashing.argon.threads', options.threads, this.#threads),
    })
  }

  async check(value: string, hashed: string): Promise<boolean> {
    if (typeof hashed !== 'string' || hashed === '') return false
    if (this.#verify && hashInfo(hashed).algorithm !== this.algorithm) {
      throw new HashAlgorithmError(`This password does not use the ${this.algorithm === 'argon2id' ? 'Argon2id' : 'Argon2i'} algorithm.`)
    }
    return passwordVerify(value, hashed)
  }

  needsRehash(hashed: string, options: Omit<ArgonOptions, 'verify'> = {}): boolean {
    const info = hashInfo(hashed)
    const memory = coerceOption('hashing.argon.memory', options.memory, this.#memory)
    const time = coerceOption('hashing.argon.time', options.time, this.#time)
    const threads = coerceOption('hashing.argon.threads', options.threads, this.#threads)
    return (
      info.algorithm !== this.algorithm ||
      info.options.memory_cost !== memory ||
      info.options.time_cost !== time ||
      info.options.threads !== threads
    )
  }

  /** A hash of this algorithm whose memory, time and threads are each at most this hasher's (Laravel's verifyConfiguration()). */
  verifyConfiguration(hashed: string): boolean {
    const { algorithm, options } = hashInfo(hashed)
    const atMost = (value: unknown, limit: number) => typeof value === 'number' && value <= limit
    return algorithm === this.algorithm && atMost(options.memory_cost, this.#memory) && atMost(options.time_cost, this.#time) && atMost(options.threads, this.#threads)
  }

  info(hashed: string): HashInfo {
    return hashInfo(hashed)
  }
}
