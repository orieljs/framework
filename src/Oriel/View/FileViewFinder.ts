import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { ViewNotFoundError } from './errors'

/** `mail::message` → namespace `mail`, view `message` (Laravel's hint path delimiter). */
const HINT = '::'

/**
 * Laravel's FileViewFinder: 'posts.index' → <location>/posts/index.<ext> for the first location and extension
 * that exist. Found paths are cached; misses are not, so a view created later is found.
 */
export class FileViewFinder {
  static readonly defaultExtensions = ['tsx', 'ts', 'jsx', 'js', 'mjs']

  private readonly locations: string[]
  private readonly hints = new Map<string, string[]>()
  private readonly views = new Map<string, string>()

  constructor(paths: string[], private readonly extensions: string[] = FileViewFinder.defaultExtensions) {
    this.locations = paths.map((path) => resolve(path))
  }

  /** The absolute path of the view file. Throws ViewNotFoundError. */
  find(name: string): string {
    const cached = this.views.get(name)
    if (cached !== undefined) return cached
    const [locations, view] = this.parse(name)
    const searched: string[] = []
    for (const location of locations) {
      for (const extension of this.extensions) {
        const file = join(location, `${view}.${extension}`)
        searched.push(file)
        if (existsSync(file)) {
          this.views.set(name, file)
          return file
        }
      }
    }
    throw new ViewNotFoundError(name, searched)
  }

  addLocation(path: string): void {
    this.locations.push(resolve(path))
  }

  prependLocation(path: string): void {
    this.locations.unshift(resolve(path))
  }

  /** Views under a namespace: addNamespace('mail', dir) makes 'mail::message' resolve to <dir>/message.tsx. */
  addNamespace(namespace: string, hints: string | string[]): void {
    const existing = this.hints.get(namespace) ?? []
    this.hints.set(namespace, [...existing, ...[hints].flat().map((path) => resolve(path))])
  }

  replaceNamespace(namespace: string, hints: string | string[]): void {
    this.hints.set(namespace, [hints].flat().map((path) => resolve(path)))
    this.flush()
  }

  getPaths(): string[] {
    return [...this.locations]
  }

  getHints(): Record<string, string[]> {
    return Object.fromEntries(this.hints)
  }

  /** Forget cached lookups. */
  flush(): void {
    this.views.clear()
  }

  /** [locations to search, relative file stem]. Dots become directories, so '..' can't climb out of a location. */
  private parse(name: string): [string[], string] {
    let locations = this.locations
    let view = name
    const at = name.indexOf(HINT)
    if (at !== -1) {
      const namespace = name.slice(0, at)
      view = name.slice(at + HINT.length)
      const hints = this.hints.get(namespace)
      if (hints === undefined) throw new ViewNotFoundError(name)
      locations = hints
    }
    const stem = view.replaceAll('.', '/')
    if (view === '' || stem.includes('\0') || isAbsolute(stem) || stem.split(/[\\/]/).some((segment) => segment === '')) {
      throw new ViewNotFoundError(name)
    }
    return [locations, stem]
  }
}
