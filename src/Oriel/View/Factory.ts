import { pathToFileURL } from 'node:url'
import type { View, ViewFactory } from '@orieljs/contracts'
import { Str, warnProcessWide } from '@orieljs/support'
import type { Component, Renderable } from './Element'
import { InvalidViewError, ViewNotFoundError } from './errors'
import type { FileViewFinder } from './FileViewFinder'
import { renderToString } from './render'
import { TsxView, type ViewEnvironment } from './TsxView'

type Composer = (view: View) => void | Promise<void>

/** Laravel's view Factory: finds views by dotted name, shares data app-wide and runs view composers. */
export class Factory implements ViewFactory, ViewEnvironment {
  private readonly shared: Record<string, unknown> = {}
  private readonly composers: Array<{ patterns: string[]; composer: Composer }> = []
  private readonly components = new Map<string, Promise<Component>>()

  constructor(private readonly finder: FileViewFinder) {}

  /** Throws ViewNotFoundError ("View [x] not found.") when no file matches. */
  make(name: string, data: Record<string, unknown> = {}): TsxView {
    return new TsxView(this, name, this.finder.find(name), data)
  }

  /** The first view that exists (Laravel's View::first()). */
  first(names: string[], data: Record<string, unknown> = {}): TsxView {
    const name = names.find((candidate) => this.exists(candidate))
    if (name === undefined) throw new ViewNotFoundError(names.join(', '))
    return this.make(name, data)
  }

  exists(name: string): boolean {
    try {
      this.finder.find(name)
      return true
    } catch (error) {
      if (error instanceof ViewNotFoundError) return false
      throw error
    }
  }

  /** App-wide data every view receives as props (view data wins on conflicts). */
  share(key: string | Record<string, unknown>, value?: unknown): void {
    warnProcessWide('View.share()', 'pass the value to the view')
    if (typeof key === 'string') this.shared[key] = value
    else Object.assign(this.shared, key)
  }

  getShared(): Record<string, unknown> {
    return { ...this.shared }
  }

  /** Runs before matching views render. Patterns use `*` wildcards: 'posts.*', '*'. */
  composer(views: string | string[], composer: Composer): void {
    this.composers.push({ patterns: [views].flat(), composer })
  }

  async callComposer(view: View): Promise<void> {
    for (const { patterns, composer } of this.composers) {
      if (patterns.some((pattern) => Str.is(pattern, view.name))) await composer(view)
    }
  }

  /** Renders TSX, a string, an Htmlable or a View (or promises of them) to HTML, like Laravel's Blade::render(). */
  renderToString(node: unknown): Promise<string> {
    return renderToString(node as Renderable)
  }

  /**
   * The view file's default-export component, imported once per path: Node's module cache would give the same module
   * back, but resolving the import again on every render costs (its loader hooks run each time). A failed load isn't
   * kept, so the next render imports it again: Node then finds a file that was missing (Bun remembers that it was), and a file
   * that did load, such as one with no default export, stays as loaded.
   */
  load(path: string, name: string): Promise<Component> {
    let loading = this.components.get(path)
    if (loading === undefined) {
      loading = this.import(path, name)
      this.components.set(path, loading)
      loading.catch(() => this.components.delete(path))
    }
    return loading
  }

  private async import(path: string, name: string): Promise<Component> {
    const module = (await import(pathToFileURL(path).href)) as { default?: unknown }
    if (typeof module.default !== 'function') {
      throw new InvalidViewError(`View [${name}] (${path}) must default-export a component function.`)
    }
    return module.default as Component
  }

  addLocation(path: string): void {
    this.finder.addLocation(path)
  }

  addNamespace(namespace: string, hints: string | string[]): this {
    this.finder.addNamespace(namespace, hints)
    return this
  }

  getFinder(): FileViewFinder {
    return this.finder
  }
}
