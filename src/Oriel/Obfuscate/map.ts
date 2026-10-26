/** Classes that are never renamed: the kits' appearance script sets `dark` before the page draws. */
export const ALWAYS_KEPT = ['dark']

const FIRST = 'abcdefghijklmnopqrstuvwxyz'
const REST = `${FIRST}0123456789`
const LENGTH = 4

/**
 * A short name for each class name. A name's short name comes from a hash of the name alone, so adding a class to the
 * CSS moves no other name, and a built file that didn't change keeps its contents along with its hashed file name.
 * Four characters, lowercase (a page in quirks mode matches classes ignoring case); when two names meet, the second
 * in order takes a five-character one. Never one of the names being renamed (so rewriting twice is rewriting once),
 * never a kept name, and never starting with `ad`, which ad blockers hide.
 */
export function buildClassMap(names: string[], keep: string[]): Record<string, string> {
  const kept = new Set([...ALWAYS_KEPT, ...keep])
  const renamed = [...new Set(names)].filter((name) => !kept.has(name)).sort()
  const taken = new Set([...names, ...kept])
  const map: Record<string, string> = {}
  for (const name of renamed) {
    for (let attempt = 0; ; attempt++) {
      const short = shortName(name, attempt)
      if (taken.has(short) || short.startsWith('ad')) continue
      taken.add(short)
      map[name] = short
      break
    }
  }
  return map
}

function shortName(name: string, attempt: number): string {
  let hash = cyrb53(attempt === 0 ? name : `${name}\u0000${attempt}`)
  let short = FIRST[hash % FIRST.length]!
  hash = Math.floor(hash / FIRST.length)
  for (let i = 1; i < (attempt === 0 ? LENGTH : LENGTH + 1); i++) {
    short += REST[hash % REST.length]
    hash = Math.floor(hash / REST.length)
  }
  return short
}

/** A 53-bit string hash (cyrb53): fast, well spread, and the same everywhere. */
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ char, 2654435761)
    h2 = Math.imul(h2 ^ char, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}
