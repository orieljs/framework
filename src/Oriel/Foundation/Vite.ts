import { existsSync, readFileSync, statSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { Application as ApplicationToken, ConfigRepository, HttpRequest, UrlGenerator, type Application, type Htmlable, type OrielError } from '@orieljs/contracts'
import { ContainerNotAvailableError, currentContainer } from '@orieljs/container'

/** One entry of Vite's build manifest (vite's ManifestChunk). */
export interface ManifestChunk {
  file: string
  src?: string
  name?: string
  isEntry?: boolean
  isDynamicEntry?: boolean
  imports?: string[]
  dynamicImports?: string[]
  css?: string[]
  assets?: string[]
  [key: string]: unknown
}
export type Manifest = Record<string, ManifestChunk>

export type TagAttributes = Record<string, string | boolean | null | undefined>
export type AttributesResolver = (src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest | undefined) => TagAttributes
export type PreloadAttributesResolver = (src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest | undefined) => TagAttributes | false

/** A missing manifest or chunk (Laravel's ViteException / ViteManifestNotFoundException). */
export class ViteError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500

  constructor(message: string) {
    super(message)
    this.name = 'ViteError'
  }
}

/** Markup the view renderer emits unescaped (Htmlable; Foundation can't import View's HtmlString). */
export class ViteHtml implements Htmlable {
  constructor(private readonly html: string) {}

  toHtml(): string {
    return this.html
  }

  toString(): string {
    return this.html
  }
}

/**
 * Marks the tags as tracked assets: when o:navigate reaches a page whose tracked URLs changed (a new build), it loads
 * the page in full rather than run the new bundle beside the old one. A tag attribute of `false` takes it off.
 */
const TRACKED: TagAttributes = { 'data-navigate-track': true }
const CSS_PATH = /\.(css|less|sass|scss|styl|stylus|pcss|postcss)(\?[^.]*)?$/

/** Parsed manifests by path, reloaded when the file changes (a long-running server outlives a `vite build`). */
const manifests = new Map<string, { mtimeMs: number; manifest: Manifest }>()

const escapeAttribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/**
 * Laravel's Illuminate\Foundation\Vite: the script, style and preload tags for Vite entry points. While the dev
 * server runs (public/hot holds its URL) it points at the dev server; otherwise it reads public/build/manifest.json.
 */
export class Vite {
  #hotFile: string | undefined
  #buildDirectory = 'build'
  #manifestFilename = 'manifest.json'
  #nonce: string | undefined
  #integrityKey: string | false = 'integrity'
  #entryPoints: string[] = []
  readonly #scriptResolvers: AttributesResolver[] = []
  readonly #styleResolvers: AttributesResolver[] = []
  readonly #preloadResolvers: PreloadAttributesResolver[] = []
  #assetPathResolver: ((path: string) => string) | undefined
  readonly #preloaded: Record<string, string[]> = {}

  constructor(protected readonly app: Application) {}

  // Configuration --------------------------------------------------------------------------------------------

  useCspNonce(nonce?: string): string {
    this.#nonce = nonce ?? randomBytes(30).toString('base64url').slice(0, 40)
    return this.#nonce
  }

  cspNonce(): string | undefined {
    return this.#nonce
  }

  useIntegrityKey(key: string | false): this {
    this.#integrityKey = key
    return this
  }

  withEntryPoints(entryPoints: string[]): this {
    this.#entryPoints = entryPoints
    return this
  }

  useHotFile(path: string): this {
    this.#hotFile = path
    return this
  }

  useBuildDirectory(path: string): this {
    this.#buildDirectory = path
    return this
  }

  useManifestFilename(filename: string): this {
    this.#manifestFilename = filename
    return this
  }

  useScriptTagAttributes(attributes: TagAttributes | AttributesResolver): this {
    this.#scriptResolvers.push(typeof attributes === 'function' ? attributes : () => attributes)
    return this
  }

  useStyleTagAttributes(attributes: TagAttributes | AttributesResolver): this {
    this.#styleResolvers.push(typeof attributes === 'function' ? attributes : () => attributes)
    return this
  }

  /** Extra preload attributes; a resolver returning false drops that preload. */
  usePreloadTagAttributes(attributes: TagAttributes | PreloadAttributesResolver | false): this {
    this.#preloadResolvers.push(typeof attributes === 'function' ? attributes : () => attributes)
    return this
  }

  createAssetPathsUsing(resolver: (path: string) => string): this {
    this.#assetPathResolver = resolver
    return this
  }

  // Dev server -----------------------------------------------------------------------------------------------

  hotFile(): string {
    return this.#hotFile ?? this.app.publicPath('hot')
  }

  isRunningHot(): boolean {
    return existsSync(this.hotFile())
  }

  /** The dev server URL written by @orieljs/vite, or undefined when it isn't running. */
  devServerUrl(): string | undefined {
    return this.isRunningHot() ? readFileSync(this.hotFile(), 'utf8').trimEnd() : undefined
  }

  // Tags -----------------------------------------------------------------------------------------------------

  /** Laravel's @vite([...]): preloads (styles first), then stylesheets, then scripts. */
  tags(entryPoints: string | string[], buildDirectory = this.#buildDirectory): ViteHtml {
    const entries = [entryPoints].flat()
    if (this.isRunningHot()) {
      return new ViteHtml(['@vite/client', ...entries].map((entry) => this.#tagForChunk(entry, this.#hotAsset(entry), undefined, undefined)).join(''))
    }
    const manifest = this.manifest(buildDirectory)
    const tags: string[] = []
    const preloads: Array<[string, string, ManifestChunk | undefined]> = []
    const cssChunk = (css: string): [string, ManifestChunk | undefined] => {
      const found = Object.entries(manifest).find(([, chunk]) => chunk.file === css)
      return found === undefined ? [css, undefined] : [found[0], found[1]]
    }
    for (const entry of entries) {
      const chunk = this.#chunk(manifest, entry)
      preloads.push([chunk.src ?? entry, this.#assetPath(`${buildDirectory}/${chunk.file}`), chunk])
      for (const name of this.#resolveImports(manifest, chunk)) {
        const imported = manifest[name]!
        preloads.push([name, this.#assetPath(`${buildDirectory}/${imported.file}`), imported])
        for (const css of imported.css ?? []) {
          const [key, partial] = cssChunk(css)
          preloads.push([key, this.#assetPath(`${buildDirectory}/${css}`), partial])
          tags.push(this.#tagForChunk(key, this.#assetPath(`${buildDirectory}/${css}`), partial, manifest))
        }
      }
      tags.push(this.#tagForChunk(entry, this.#assetPath(`${buildDirectory}/${chunk.file}`), chunk, manifest))
      for (const css of chunk.css ?? []) {
        const [key, partial] = cssChunk(css)
        preloads.push([key, this.#assetPath(`${buildDirectory}/${css}`), partial])
        tags.push(this.#tagForChunk(key, this.#assetPath(`${buildDirectory}/${css}`), partial, manifest))
      }
    }
    const uniqueTags = [...new Set(tags)]
    const stylesheets = uniqueTags.filter((tag) => tag.startsWith('<link'))
    const scripts = uniqueTags.filter((tag) => !tag.startsWith('<link'))
    const seen = new Set<string>()
    const uniquePreloads = preloads.filter(([, url]) => (seen.has(url) ? false : (seen.add(url), true)))
    const sorted = [...uniquePreloads.filter(([, url]) => CSS_PATH.test(url)), ...uniquePreloads.filter(([, url]) => !CSS_PATH.test(url))]
    const preloadTags = sorted.map(([src, url, chunk]) => this.#preloadTag(src, url, chunk, manifest))
    return new ViteHtml(preloadTags.join('') + stylesheets.join('') + scripts.join(''))
  }

  /** Laravel's @viteReactRefresh: the React Refresh preamble while the dev server runs; nothing otherwise. */
  reactRefresh(): ViteHtml | undefined {
    if (!this.isRunningHot()) return undefined
    const attributes = this.#parseAttributes({ nonce: this.#nonce ?? false })
    return new ViteHtml(
      [
        `<script type="module" ${attributes.join(' ')}>`,
        `    import RefreshRuntime from '${this.#hotAsset('@react-refresh')}'`,
        '    RefreshRuntime.injectIntoGlobalHook(window)',
        '    window.$RefreshReg$ = () => {}',
        '    window.$RefreshSig$ = () => (type) => type',
        '    window.__vite_plugin_react_preamble_installed__ = true',
        '</script>',
      ].join('\n'),
    )
  }

  /** The URL of a processed asset (Vite::asset('resources/images/logo.svg')). */
  asset(path: string, buildDirectory = this.#buildDirectory): string {
    if (this.isRunningHot()) return this.#hotAsset(path)
    return this.#assetPath(`${buildDirectory}/${this.#chunk(this.manifest(buildDirectory), path).file}`)
  }

  /** The built file's contents (Vite::content()). */
  content(path: string, buildDirectory = this.#buildDirectory): string {
    const chunk = this.#chunk(this.manifest(buildDirectory), path)
    const file = this.app.publicPath(join(buildDirectory, chunk.file))
    if (!existsSync(file)) throw new ViteError(`Unable to locate file from Vite manifest: ${file}.`)
    return readFileSync(file, 'utf8')
  }

  /** md5 of the manifest (a cache-busting asset version); undefined while hot or without a build. */
  manifestHash(buildDirectory = this.#buildDirectory): string | undefined {
    if (this.isRunningHot()) return undefined
    const path = this.manifestPath(buildDirectory)
    return existsSync(path) ? createHash('md5').update(readFileSync(path)).digest('hex') : undefined
  }

  manifestPath(buildDirectory = this.#buildDirectory): string {
    return this.app.publicPath(join(buildDirectory, this.#manifestFilename))
  }

  manifest(buildDirectory = this.#buildDirectory): Manifest {
    const path = this.manifestPath(buildDirectory)
    if (!existsSync(path)) throw new ViteError(`Vite manifest not found at: ${path}`)
    const { mtimeMs } = statSync(path)
    const cached = manifests.get(path)
    if (cached !== undefined && cached.mtimeMs === mtimeMs) return cached.manifest
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest
    manifests.set(path, { mtimeMs, manifest })
    return manifest
  }

  /** URL → the attributes of the preload tags rendered so far (without href), for Link headers. */
  preloadedAssets(): Record<string, string[]> {
    return { ...this.#preloaded }
  }

  /** Renders withEntryPoints() (Vite is Htmlable, like Laravel's). */
  toHtml(): string {
    return this.tags(this.#entryPoints).toHtml()
  }

  // Internals ------------------------------------------------------------------------------------------------

  #hotAsset(path: string): string {
    return `${this.devServerUrl() ?? ''}/${path}`
  }

  #assetPath(path: string): string {
    if (this.#assetPathResolver !== undefined) return this.#assetPathResolver(path)
    if (this.app.bound(UrlGenerator)) return this.app.make(UrlGenerator).asset(path)
    const base = this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository).get<string | null>('app.asset_url', null) : null
    return `${(base ?? '').replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  }

  #chunk(manifest: Manifest, file: string): ManifestChunk {
    const chunk = manifest[file]
    if (chunk === undefined) throw new ViteError(`Unable to locate file in Vite manifest: ${file}.`)
    return chunk
  }

  /** Every static import, depth first, each once. */
  #resolveImports(manifest: Manifest, chunk: ManifestChunk, seen = new Set<string>()): string[] {
    const imports: string[] = []
    for (const name of chunk.imports ?? []) {
      if (seen.has(name)) continue
      seen.add(name)
      imports.push(name)
      const imported = manifest[name]
      if (imported !== undefined) imports.push(...this.#resolveImports(manifest, imported, seen))
    }
    return imports
  }

  #tagForChunk(src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest | undefined): string {
    if (CSS_PATH.test(url)) {
      const attributes = this.#parseAttributes({ rel: 'stylesheet', href: url, nonce: this.#nonce ?? false, ...TRACKED, ...this.#styleAttributes(src, url, chunk, manifest) })
      return `<link ${attributes.join(' ')} />`
    }
    const attributes = this.#parseAttributes({ type: 'module', src: url, nonce: this.#nonce ?? false, ...TRACKED, ...this.#scriptAttributes(src, url, chunk, manifest) })
    return `<script ${attributes.join(' ')}></script>`
  }

  #preloadTag(src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest): string {
    const css = CSS_PATH.test(url)
    let attributes: TagAttributes = {
      rel: css ? 'preload' : 'modulepreload',
      as: css ? 'style' : 'script',
      href: url,
      nonce: this.#nonce ?? false,
      crossorigin: (css ? this.#styleAttributes(src, url, chunk, manifest) : this.#scriptAttributes(src, url, chunk, manifest)).crossorigin ?? false,
    }
    if (this.#integrityKey !== false) attributes.integrity = (chunk?.[this.#integrityKey] as string | undefined) ?? false
    for (const resolver of this.#preloadResolvers) {
      const resolved = resolver(src, url, chunk, manifest)
      if (resolved === false) return ''
      attributes = { ...attributes, ...resolved }
    }
    const { href: _href, ...rest } = attributes
    this.#preloaded[url] = this.#parseAttributes(rest)
    return `<link ${this.#parseAttributes(attributes).join(' ')} />`
  }

  #scriptAttributes(src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest | undefined): TagAttributes {
    let attributes: TagAttributes = this.#integrityKey !== false ? { integrity: (chunk?.[this.#integrityKey] as string | undefined) ?? false } : {}
    for (const resolver of this.#scriptResolvers) attributes = { ...attributes, ...resolver(src, url, chunk, manifest) }
    return attributes
  }

  #styleAttributes(src: string, url: string, chunk: ManifestChunk | undefined, manifest: Manifest | undefined): TagAttributes {
    let attributes: TagAttributes = this.#integrityKey !== false ? { integrity: (chunk?.[this.#integrityKey] as string | undefined) ?? false } : {}
    for (const resolver of this.#styleResolvers) attributes = { ...attributes, ...resolver(src, url, chunk, manifest) }
    return attributes
  }

  /** false/null/undefined are dropped, true is a bare attribute, anything else name="value". */
  #parseAttributes(attributes: TagAttributes): string[] {
    return Object.entries(attributes)
      .filter(([, value]) => value !== false && value !== null && value !== undefined)
      .map(([name, value]) => (value === true ? name : `${name}="${escapeAttribute(String(value))}"`))
  }
}

/**
 * The Vite instance for the current context: the request's own (scoped, so a CSP nonce stays in its request),
 * else a fresh one for the application (a mail view rendered by a queue worker).
 */
export function currentVite(): Vite {
  const container = currentContainer()
  if (container === undefined) throw new ContainerNotAvailableError('Vite')
  if (container.bound(HttpRequest)) return container.make(Vite)
  return new Vite(container.make(ApplicationToken))
}

/** vite(['resources/js/app.tsx']) → the tags (Laravel's @vite); vite() → the Vite instance. */
export function vite(): Vite
export function vite(entryPoints: string | string[], buildDirectory?: string): ViteHtml
export function vite(entryPoints?: string | string[], buildDirectory?: string): Vite | ViteHtml {
  const instance = currentVite()
  return entryPoints === undefined ? instance : instance.tags(entryPoints, buildDirectory)
}

/** Laravel's @viteReactRefresh: put it before vite([...]) in the root view of a React app. */
export function viteReactRefresh(): ViteHtml | undefined {
  return currentVite().reactRefresh()
}
