import bcrypt from 'bcryptjs'
import { verify as argonVerify } from '@node-rs/argon2'

export interface HashInfo {
  algorithm: string
  options: Record<string, unknown>
}

const BCRYPT = /^\$2[abxy]\$(\d{2})\$[./A-Za-z0-9]{53}$/
const ARGON = /^\$(argon2id|argon2i)\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/

/** PHP's password_get_info(): the algorithm name ('bcrypt', 'argon2i', 'argon2id' or 'unknown') and its options. */
export function hashInfo(hashed: string): HashInfo {
  const bcryptMatch = BCRYPT.exec(hashed)
  if (bcryptMatch) return { algorithm: 'bcrypt', options: { cost: Number(bcryptMatch[1]) } }
  const argonMatch = ARGON.exec(hashed)
  if (argonMatch) {
    return {
      algorithm: argonMatch[1]!,
      options: { memory_cost: Number(argonMatch[2]), time_cost: Number(argonMatch[3]), threads: Number(argonMatch[4]) },
    }
  }
  return { algorithm: 'unknown', options: {} }
}

/** PHP's password_verify(): checks a value against a bcrypt or argon2 hash, whatever the configured driver. */
export async function passwordVerify(value: string, hashed: string): Promise<boolean> {
  const { algorithm } = hashInfo(hashed)
  try {
    if (algorithm === 'bcrypt') return await bcrypt.compare(value, hashed)
    if (algorithm === 'argon2i' || algorithm === 'argon2id') return await argonVerify(hashed, value)
  } catch {
    return false
  }
  return false
}
