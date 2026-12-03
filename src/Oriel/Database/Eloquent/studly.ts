import { Str } from '@orieljs/support'

// Str.studly() is pure, and the names it gets here (attributes, scopes) recur on every read: each is computed once.
// Names can come from requests (model[key]), so at most this many are kept; past them each is computed again.
const MAX_NAMES = 1000
const names = new Map<string, string>()

/** Str.studly(name), computed once per name: an accessor's get<Name>Attribute, a builder's scope<Name>. */
export function studlyName(name: string): string {
  let studly = names.get(name)
  if (studly === undefined) {
    studly = Str.studly(name)
    if (names.size < MAX_NAMES) names.set(name, studly)
  }
  return studly
}
