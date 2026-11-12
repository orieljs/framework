import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Application } from '@orieljs/contracts'
import { isPublicAsset } from '@orieljs/support'
import { handleSafely, terminateRequest } from '../server/types'
import { exportFileName, sameSiteLinks, sitePath } from './paths'

export interface ExportOptions {
  /** The folder the site is written to. */
  output: string
  /** The URL the pages are requested at (the app's `app.url`); only its origin's links are followed. */
  baseUrl: string
  /** Follow every same-site link from `/` (and from `paths`). */
  crawl: boolean
  /** Paths exported besides `/` (pages nothing links to, a feed, …). */
  paths: string[]
  /** Paths left out; `*` matches anything (`/drafts/*`). */
  exclude: string[]
  /** `/docs/routing` → `docs/routing.html` (`'html'`) or `docs/routing/index.html` (`'directory'`). */
  fileNames: 'html' | 'directory'
  /** Copied into the output first (the built assets, images); false copies nothing. */
  publicPath: string | false
}

export interface ExportResult {
  /** The paths written, in the order they were found. */
  pages: string[]
  /** Redirects met while following links: listed, not written. */
  redirects: Array<{ path: string; location: string }>
  /** Whether the app's 404 page was written as `404.html`. */
  notFoundPage: boolean
}

/** A page answered with an error: the export stops, and the last export stays as it was. */
export class ExportError extends Error {
  override readonly name = 'ExportError'

  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`[${path}] answered ${status}.`)
  }
}

/** The file that marks a folder as made by the export, so the next export may replace it. */
const MARKER = '.oriel-export'

/** A path nothing routes to, for the app's 404 page. */
const NOT_FOUND_PATH = '/__oriel-export-not-found__'

/**
 * Exports an app's pages as files: requests `/` and `paths` inside the process (as `serve` handles a request),
 * follows same-site links, and writes every page into `output`, after a copy of `publicPath`. The site is written
 * into a temporary folder beside `output` and swapped in at the end, so a failed export leaves the last one intact.
 */
export async function exportSite(app: Application, options: ExportOptions): Promise<ExportResult> {
  const output = resolve(options.output)
  const publicPath = options.publicPath === false ? undefined : resolve(options.publicPath)
  if (publicPath !== undefined && existsSync(join(publicPath, 'hot'))) {
    throw new Error('The Vite dev server is running (public/hot exists): stop `npm run dev`, build the assets with `npm run build`, then export.')
  }
  assertReplaceable(output)

  const staging = await mkdtemp(join(dirname(output), `.${basename(output)}-`))
  try {
    if (publicPath !== undefined && existsSync(publicPath)) {
      await cp(publicPath, staging, { recursive: true, filter: (source) => basename(source) !== 'hot' && !lstatSync(source).isSymbolicLink() && isPublicAsset(relative(publicPath, source)) })
    }
    const excluded = (path: string) => options.exclude.some((pattern) => wildcard(pattern).test(path))
    const isPublicFile = (path: string) => publicPath !== undefined && path !== '/' && isFile(join(publicPath, path))
    const queue = [...new Set(['/', ...options.paths.map(rooted)])].filter((path) => path === '/' || !excluded(path))
    const seen = new Set(queue)
    const pages: string[] = []
    const redirects: ExportResult['redirects'] = []

    while (queue.length > 0) {
      const path = queue.shift()!
      const url = new URL(path, options.baseUrl).href
      const answer = await fetchPage(app, url)
      if (answer.status >= 300 && answer.status < 400) {
        const location = new URL(answer.headers.get('location') ?? '/', url).href
        redirects.push({ path, location })
        // The page it points at is exported too, even when nothing links to it.
        const target = sitePath(location, url, options.baseUrl)
        if (target !== undefined && !seen.has(target) && !excluded(target) && !isPublicFile(target)) {
          seen.add(target)
          queue.push(target)
        }
        continue
      }
      if (answer.status >= 400) throw new ExportError(path, answer.status)
      await writeInto(staging, exportFileName(path, options.fileNames), answer.body)
      pages.push(path)
      if (!options.crawl || !isHtml(answer.headers)) continue
      for (const link of sameSiteLinks(answer.body.toString('utf8'), url, options.baseUrl)) {
        if (seen.has(link) || excluded(link) || isPublicFile(link)) continue
        seen.add(link)
        queue.push(link)
      }
    }

    const notFound = await fetchPage(app, new URL(NOT_FOUND_PATH, options.baseUrl).href)
    const notFoundPage = notFound.status === 404 && isHtml(notFound.headers)
    if (notFoundPage) await writeInto(staging, '404.html', notFound.body)

    await writeFile(join(staging, MARKER), '')
    await rm(output, { recursive: true, force: true })
    await rename(staging, output)
    return { pages, redirects, notFoundPage }
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    throw error
  }
}

/** The export only replaces a folder it made (or an empty one): `--output=.` must never delete the app. */
function assertReplaceable(output: string): void {
  if (!existsSync(output)) return
  if (statSync(output).isDirectory() && (existsSync(join(output, MARKER)) || readdirSync(output).length === 0)) return
  throw new Error(`[${output}] exists and wasn't made by oriel export: remove it, or export somewhere else with --output.`)
}

async function fetchPage(app: Application, url: string): Promise<{ status: number; headers: Headers; body: Buffer }> {
  const request = new Request(url, { headers: { accept: 'text/html' } })
  const response = await handleSafely(app, request)
  const body = Buffer.from(await response.arrayBuffer())
  await terminateRequest(app, request, response)
  return { status: response.status, headers: response.headers, body }
}

async function writeInto(folder: string, file: string, body: Buffer): Promise<void> {
  const path = join(folder, file)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, body)
}

const isHtml = (headers: Headers) => (headers.get('content-type') ?? '').includes('text/html')

const rooted = (path: string) => (path.startsWith('/') ? path : `/${path}`)

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

const wildcard = (pattern: string) => new RegExp(`^${rooted(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)
