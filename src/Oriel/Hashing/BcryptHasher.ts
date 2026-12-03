import bcrypt from 'bcryptjs'
import type { Hasher } from '@orieljs/contracts'
import { coerceOption } from './coerce'
import { HashAlgorithmError } from './errors'
import { hashInfo, passwordVerify, type HashInfo } from './info'

export interface BcryptOptions {
  rounds?: number
  verify?: boolean
}

/** Laravel's BcryptHasher: `$2y$` hashes (what PHP's password_hash produces), cost `rounds` (default 12). */
export class BcryptHasher implements Hasher {
  readonly #rounds: number
  readonly #verify: boolean

  constructor(options: BcryptOptions = {}) {
    this.#rounds = coerceOption('hashing.bcrypt.rounds', options.rounds, 12)
    this.#verify = options.verify ?? true
  }

  async make(value: string, options: { rounds?: number } = {}): Promise<string> {
    const rounds = coerceOption('hashing.bcrypt.rounds', options.rounds, this.#rounds)
    const hashed = await bcrypt.hash(value, rounds)
    return hashed.replace(/^\$2b\$/, '$2y$')
  }

  async check(value: string, hashed: string): Promise<boolean> {
    if (typeof hashed !== 'string' || hashed === '') return false
    if (this.#verify && hashInfo(hashed).algorithm !== 'bcrypt') {
      throw new HashAlgorithmError('This password does not use the Bcrypt algorithm.')
    }
    return passwordVerify(value, hashed)
  }

  needsRehash(hashed: string, options: { rounds?: number } = {}): boolean {
    const info = hashInfo(hashed)
    const rounds = coerceOption('hashing.bcrypt.rounds', options.rounds, this.#rounds)
    return info.algorithm !== 'bcrypt' || info.options.cost !== rounds
  }

  /** A bcrypt hash whose cost is at most this hasher's rounds (Laravel's verifyConfiguration()). */
  verifyConfiguration(hashed: string): boolean {
    const info = hashInfo(hashed)
    return info.algorithm === 'bcrypt' && typeof info.options.cost === 'number' && info.options.cost <= this.#rounds
  }

  info(hashed: string): HashInfo {
    return hashInfo(hashed)
  }
}
