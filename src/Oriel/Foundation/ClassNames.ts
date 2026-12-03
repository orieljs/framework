import { existsSync, readFileSync, statSync } from 'node:fs'
import type { Application, ClassNames as ClassNamesContract } from '@orieljs/contracts'
import { rewriteHtml } from '@orieljs/obfuscate'

/**
 * The class names of a scrambled production build, read from `bootstrap/cache/classes.json`. The file is read again when
 * a new build replaces it, and ignored while `public/hot` exists (the Vite dev server's CSS keeps the names as written)
 * and while the app runs its tests, which check the HTML its views write.
 */
export class ClassNameMap implements ClassNamesContract {
  #loaded: { modified: number; classes: Record<string, string> } | undefined
  // In production the files are checked at most once a second, and the answer kept in between.
  #checked: { at: number; classes: Record<string, string> | undefined } | undefined

  constructor(private readonly app: Application) {}

  /** The map, or undefined: no scrambled build, the dev server is running, or the app is running its tests. */
  classes(): Record<string, string> | undefined {
    if (this.#testing()) return undefined
    if (!this.app.isProduction()) return this.#read()
    const now = Date.now()
    if (this.#checked === undefined || now - this.#checked.at >= 1000) this.#checked = { at: now, classes: this.#read() }
    return this.#checked.classes
  }

  #read(): Record<string, string> | undefined {
    if (existsSync(this.app.publicPath('hot'))) return undefined
    const file = this.app.bootstrapPath('cache/classes.json')
    const modified = statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (modified === undefined) {
      this.#loaded = undefined
      return undefined
    }
    if (this.#loaded?.modified !== modified) {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { classes?: Record<string, string> }
      this.#loaded = { modified, classes: parsed.classes ?? {} }
    }
    return Object.keys(this.#loaded.classes).length === 0 ? undefined : this.#loaded.classes
  }

  /** The app runs its tests: Oriel's TestCase sets APP_ENV=testing, which a test that switches app.env leaves set. */
  #testing(): boolean {
    return this.app.runningUnitTests() || process.env.APP_ENV === 'testing'
  }

  get active(): boolean {
    return this.classes() !== undefined
  }

  html(html: string): string {
    const classes = this.classes()
    return classes === undefined ? html : rewriteHtml(html, classes)
  }
}
