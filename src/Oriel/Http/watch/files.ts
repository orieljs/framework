import { existsSync, statSync, watch as watchPath } from 'node:fs'
import { join } from 'node:path'

/**
 * The folders `serve --watch` watches under the app's base path: the server's code, its configuration, the routes,
 * the server-rendered views and the translations. Not `resources/js` or `resources/css` (Vite's), `public`, `storage`,
 * `database` (the SQLite file changes on every write) or `tests`.
 */
export const WATCHED_FOLDERS: readonly string[] = ['app', 'bootstrap', 'config', 'lang', 'resources/lang', 'resources/views', 'routes']

/** Files in the base path itself that restart the server, besides `.env` and `.env.*`. */
export const WATCHED_ROOT_FILES: readonly string[] = ['package.json', 'tsconfig.json']

/** Build output inside a watched folder, ignored with everything in it: the SSR bundle (`vite build --ssr`) and caches. */
const IGNORED_FOLDERS = ['bootstrap/ssr', 'bootstrap/cache']

const CODE_FILE = /\.(?:[cm]?[jt]sx?|json)$/
const DECLARATION_FILE = /\.d\.[cm]?ts$/
/** Editor swap and backup files: Vim's `.swp` to `.swa` and `.swx`, `~` backups, JetBrains' safe-write copies. */
const EDITOR_FILE = /(?:\.sw[a-px]|~|___jb_(?:tmp|old)___)$/

/** `.env` and `.env.*` (`.env.local`, `.env.testing`, …), except `.env.example` and editor swap and backup files. */
export const isEnvironmentFile = (name: string): boolean =>
  (name === '.env' || name.startsWith('.env.')) && name !== '.env.example' && !EDITOR_FILE.test(name)

/**
 * Whether a change to `path` (relative to the base path, `/`-separated) restarts the server: a TypeScript,
 * JavaScript or JSON file in a watched folder (not a `.d.ts`, nothing under a dot-folder, node_modules or the build
 * output, no editor swap or backup file), a name without an extension there (a folder that was moved or removed, but
 * not the build output's own folders), an env file, `package.json` or `tsconfig.json`.
 */
export function isWatchedPath(path: string): boolean {
  const segments = path.split('/')
  if (segments.length === 1) return isEnvironmentFile(path) || WATCHED_ROOT_FILES.includes(path)
  if (!WATCHED_FOLDERS.some((folder) => path.startsWith(`${folder}/`))) return false
  if (IGNORED_FOLDERS.some((folder) => path === folder || path.startsWith(`${folder}/`))) return false
  if (segments.some((segment) => segment.startsWith('.') || segment === 'node_modules')) return false
  const name = segments.at(-1)!
  if (DECLARATION_FILE.test(name)) return false
  return CODE_FILE.test(name) || !name.includes('.')
}

/** The part of a node:fs FSWatcher used here. */
export interface WatchHandle {
  close(): void
  on(event: 'error', listener: (error: Error) => void): unknown
}

/** node:fs watch(), replaceable in tests. */
export type WatchFolder = (
  path: string,
  options: { recursive: boolean },
  listener: (event: string, file: string | null) => void,
) => WatchHandle

export interface WatchFilesOptions {
  /** Quiet time after the last change before `onChange` runs, in ms. Default 200 (Node's `--watch`). */
  debounce?: number
  /**
   * For this long after the start (ms), a change to a file last modified before the start, or to a path that doesn't
   * exist, is dropped. Default 1000: Node's watcher on macOS reports what was written just before it started, and the
   * watched folder itself under its own name (`app/app`).
   */
  settle?: number
  /** A folder (relative to the base path, `.` for the base path) that could not be watched, or stopped being. */
  onError?: (folder: string, error: Error) => void
  watch?: WatchFolder
}

export interface FileWatcher {
  close(): void
}

const toSlashes = (file: string): string => file.split('\\').join('/')

/**
 * Watches the base path (not recursively: the env files, package.json, tsconfig.json) and each watched folder that
 * exists (recursively, with the runtime's fs.watch), and calls `onChange` with the changed files once no change has
 * come for `debounce` ms. A folder created later is watched from the next start; a file removed in the first second
 * (`settle`) counts only with the next change.
 */
export function watchFiles(basePath: string, onChange: (files: string[]) => void, options: WatchFilesOptions = {}): FileWatcher {
  const watch: WatchFolder = options.watch ?? ((path, watchOptions, listener) => watchPath(path, watchOptions, listener))
  const debounce = options.debounce ?? 200
  const onError = options.onError ?? (() => {})
  const changed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = options.settle ?? 1000
  const startedAt = Date.now()
  /** A change reported in the settle time for something that didn't change since the start (1 ms: Date.now() is whole ms). */
  const reportedLate = (path: string): boolean => {
    if (Date.now() - startedAt >= settle) return false
    try {
      const modified = statSync(join(basePath, path), { throwIfNoEntry: false })?.mtimeMs
      return modified === undefined || modified < startedAt + 1
    } catch {
      return false
    }
  }

  const record = (path: string) => {
    if (!isWatchedPath(path) || reportedLate(path)) return
    changed.add(path)
    clearTimeout(timer)
    timer = setTimeout(() => {
      const files = [...changed]
      changed.clear()
      onChange(files)
    }, debounce)
  }

  const handles: WatchHandle[] = []
  const start = (folder: string, recursive: boolean, toPath: (file: string | null) => string | undefined) => {
    try {
      const handle = watch(folder === '.' ? basePath : join(basePath, folder), { recursive }, (_event, file) => {
        const path = toPath(file)
        if (path !== undefined) record(path)
      })
      handle.on('error', (error) => onError(folder, error))
      handles.push(handle)
    } catch (error) {
      onError(folder, error as Error)
    }
  }

  start('.', false, (file) => (file === null ? undefined : toSlashes(file)))
  for (const folder of WATCHED_FOLDERS) {
    if (existsSync(join(basePath, folder))) start(folder, true, (file) => `${folder}/${file === null ? '' : toSlashes(file)}`)
  }

  return {
    close() {
      clearTimeout(timer)
      changed.clear()
      for (const handle of handles) handle.close()
    },
  }
}
