import { DOCS_SITE } from './docs'
import type { IdeInfo } from './info'
import { liveNameFromPath } from './paths'

/** Where each hover links: the docs page (and section) for each kind of string. */
export const DOCS_LINKS = {
  config: `${DOCS_SITE}/configuration#accessing-configuration-values`,
  env: `${DOCS_SITE}/configuration#environment-configuration`,
  view: `${DOCS_SITE}/views#creating-and-rendering-views`,
  route: `${DOCS_SITE}/routing#named-routes`,
  inertia: `${DOCS_SITE}/inertia#creating-responses`,
  'live-action': `${DOCS_SITE}/live#actions`,
  'live-property': `${DOCS_SITE}/live#properties`,
}

export type LiveComponentInfo = IdeInfo['live'][number]

/**
 * The Live component an `o:` attribute belongs to: the one in this file (`file` is relative to the app, with `/`),
 * else the only one named after the class. Undefined outside a Live component.
 */
export function liveComponent(info: IdeInfo, file: string, component: string | null): LiveComponentInfo | undefined {
  if (component === null) return undefined
  const here = info.live.find((entry) => entry.file === file)
  if (here) return here
  const name = liveNameFromPath(component)
  const named = info.live.filter((entry) => entry.name === name || entry.name.endsWith(`.${name}`))
  return named.length === 1 ? named[0] : undefined
}

/** The method an `o:` action calls: `save`, `publish(5)` → `publish`; `$refresh` and `$set(…)` are Live's own. */
export function actionName(value: string): { name: string; offset: number; magic: boolean } | undefined {
  const match = /^(\s*)([A-Za-z_$][\w$]*)/.exec(value)
  if (!match) return undefined
  return { name: match[2]!, offset: match[1]!.length, magic: match[2]!.startsWith('$') }
}

/** The property `o:model` binds: `title`, `form.title` → `title`. */
export function propertyName(value: string): { name: string; offset: number } | undefined {
  const match = /^(\s*)([A-Za-z_$][\w$]*)/.exec(value)
  return match ? { name: match[2]!, offset: match[1]!.length } : undefined
}

/** The closest of `candidates` to `name`, two edits away at most. */
export function closest(name: string, candidates: readonly string[]): string | undefined {
  let best: string | undefined
  let bestDistance = 3
  for (const candidate of candidates) {
    const distance = editDistance(name, candidate)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

/** Levenshtein's distance: the insertions, deletions and substitutions that turn one string into the other. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]!
}

/** A config value as it reads in TypeScript: `'Oriel'`, `true`, `null`. */
export const showValue = (value: string | number | boolean | null): string => (typeof value === 'string' ? `'${value}'` : String(value))
