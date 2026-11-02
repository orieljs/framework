import { randomInt } from 'node:crypto'

const CHARACTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'

const part = () => Array.from({ length: 5 }, () => CHARACTERS[randomInt(CHARACTERS.length)]).join('')

/** One-time codes for when the phone or the mailbox is gone: `count` distinct `xxxxx-xxxxx` (letters and digits). */
export function generateRecoveryCodes(count = 8): string[] {
  const codes = new Set<string>()
  while (codes.size < count) codes.add(`${part()}-${part()}`)
  return [...codes]
}

/** A code as typed, made comparable: no spaces or dashes, lower case (`123 456`, `AB12C-DE34F`). */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, '').toLowerCase()
}
