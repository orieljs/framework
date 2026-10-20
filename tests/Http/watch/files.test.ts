import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { isEnvironmentFile, isWatchedPath, watchFiles, WATCHED_FOLDERS, type WatchFolder } from '../../../src/Oriel/Http/watch/files'

afterEach(() => {
  vi.useRealTimers()
})

describe('isWatchedPath', () => {
  test.each([
    'app/Http/Controllers/PostController.ts',
    'app/Live/Counter.tsx',
    'app/Models/User.mts',
    'bootstrap/app.ts',
    'bootstrap/providers.ts',
    'config/app.ts',
    'config/legacy.js',
    'lang/en.json',
    'lang/en/messages.ts',
    'resources/lang/fr.json',
    'resources/views/welcome.tsx',
    'resources/views/emails/order.jsx',
    'routes/web.ts',
    'routes/console.cjs',
    'app/Http/Controllers',
    '.env',
    '.env.local',
    '.env.testing',
    'package.json',
    'tsconfig.json',
  ])('a change to %s restarts the server', (path) => {
    expect(isWatchedPath(path)).toBe(true)
  })

  test.each([
    'resources/js/app.tsx',
    'resources/js/pages/Dashboard.vue',
    'resources/css/app.css',
    'resources/views/welcome.tsx.swp',
    'resources/views/.welcome.tsx.swp',
    'app/.DS_Store',
    'app/Models/User.ts~',
    'app/node_modules/x/index.js',
    'app/types/models.d.ts',
    'bootstrap/ssr',
    'bootstrap/ssr/ssr.js',
    'bootstrap/cache',
    'bootstrap/cache/routes.json',
    'storage/logs/oriel.log',
    'database/database.sqlite',
    'database/migrations/0001_create_users_table.ts',
    'public/build/manifest.json',
    'tests/Feature/ExampleTest.ts',
    'types/models.d.ts',
    'node_modules/@orieljs/framework/package.json',
    '.env.example',
    '.env.swp',
    '.env.local~',
    'README.md',
    'vite.config.ts',
  ])('a change to %s does not', (path) => {
    expect(isWatchedPath(path)).toBe(false)
  })

  test('the env files are .env and .env.* except .env.example and editor swap and backup files', () => {
    expect(['.env', '.env.local', '.env.production', '.env.example', 'env', '.environment'].map(isEnvironmentFile)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ])
    expect(['.env.swp', '.env.swo', '.env.local.swp', '.env.local~', '.env.local___jb_tmp___'].map(isEnvironmentFile)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ])
  })
})

/** A watch function that records what is watched and lets the test report changes. */
function fakeWatch(failing: string[] = []) {
  const watched: { path: string; recursive: boolean; closed: boolean; emit: (file: string | null) => void; fail: (error: Error) => void }[] = []
  const watch: WatchFolder = (path, options, listener) => {
    if (failing.includes(path)) throw Object.assign(new Error('System limit for number of file watchers reached'), { code: 'ENOSPC' })
    let onError: (error: Error) => void = () => {}
    const entry = {
      path,
      recursive: options.recursive,
      closed: false,
      emit: (file: string | null) => listener('rename', file),
      fail: (error: Error) => onError(error),
    }
    watched.push(entry)
    return {
      close: () => void (entry.closed = true),
      on: (_event: 'error', handler: (error: Error) => void) => {
        onError = handler
      },
    }
  }
  return { watch, watched }
}

describe('watchFiles', () => {
  test('watches the base path itself and each watched folder that exists, recursively', () => {
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    try {
      for (const folder of ['app', 'config', 'routes', 'resources/views', 'storage']) mkdirSync(join(base, folder), { recursive: true })
      const { watch, watched } = fakeWatch()
      const watcher = watchFiles(base, () => {}, { watch, settle: 0 })
      expect(watched.map(({ path, recursive }) => [path, recursive])).toEqual([
        [base, false],
        [join(base, 'app'), true],
        [join(base, 'config'), true],
        [join(base, 'resources/views'), true],
        [join(base, 'routes'), true],
      ])
      watcher.close()
      expect(watched.every((entry) => entry.closed)).toBe(true)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('reports a burst of changes once, after 200 ms of quiet, with each watched file once', () => {
    vi.useFakeTimers()
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    try {
      mkdirSync(join(base, 'app/Http'), { recursive: true })
      mkdirSync(join(base, 'routes'))
      const { watch, watched } = fakeWatch()
      const batches: string[][] = []
      watchFiles(base, (files) => batches.push(files), { watch, settle: 0 })
      const [root, app, routes] = watched
      app!.emit('Http/Kernel.ts')
      vi.advanceTimersByTime(150)
      routes!.emit('web.ts')
      app!.emit('Http/Kernel.ts')
      app!.emit('Http/.Kernel.ts.swp')
      root!.emit('.env')
      root!.emit('storage')
      vi.advanceTimersByTime(199)
      expect(batches).toEqual([])
      vi.advanceTimersByTime(1)
      expect(batches).toEqual([['app/Http/Kernel.ts', 'routes/web.ts', '.env']])
      app!.emit('Http\\Middleware\\Auth.ts')
      vi.advanceTimersByTime(200)
      expect(batches[1]).toEqual(['app/Http/Middleware/Auth.ts'])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('a change with no file name counts for its folder; ignored files never start the timer', () => {
    vi.useFakeTimers()
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    try {
      mkdirSync(join(base, 'config'))
      const { watch, watched } = fakeWatch()
      const batches: string[][] = []
      watchFiles(base, (files) => batches.push(files), { watch, settle: 0 })
      watched[1]!.emit('cache.json~')
      watched[0]!.emit(null)
      vi.advanceTimersByTime(1000)
      expect(batches).toEqual([])
      watched[1]!.emit(null)
      vi.advanceTimersByTime(200)
      expect(batches).toEqual([['config/']])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('in the first second, a change to a file older than the watcher, or to a missing path, is dropped', () => {
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    try {
      mkdirSync(join(base, 'app'))
      writeFileSync(join(base, 'app/Old.ts'), 'export {}\n')
      writeFileSync(join(base, 'app/New.ts'), 'export {}\n')
      utimesSync(join(base, 'app/Old.ts'), new Date(Date.now() - 10_000), new Date(Date.now() - 10_000))
      utimesSync(join(base, 'app/New.ts'), new Date(Date.now() + 10_000), new Date(Date.now() + 10_000))
      vi.useFakeTimers()
      const { watch, watched } = fakeWatch()
      const batches: string[][] = []
      watchFiles(base, (files) => batches.push(files), { watch })
      watched[1]!.emit('Old.ts')
      watched[1]!.emit('app')
      watched[1]!.emit('New.ts')
      vi.advanceTimersByTime(200)
      expect(batches).toEqual([['app/New.ts']])
      vi.advanceTimersByTime(800)
      watched[1]!.emit('Old.ts')
      watched[1]!.emit('Gone.ts')
      vi.advanceTimersByTime(200)
      expect(batches[1]).toEqual(['app/Old.ts', 'app/Gone.ts'])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('a folder that cannot be watched is reported and the others still are', () => {
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    try {
      mkdirSync(join(base, 'app'))
      mkdirSync(join(base, 'routes'))
      const { watch, watched } = fakeWatch([join(base, 'app')])
      const errors: string[] = []
      watchFiles(base, () => {}, { watch, settle: 0, onError: (path, error) => errors.push(`${path}: ${error.message}`) })
      expect(watched.map(({ path }) => path)).toEqual([base, join(base, 'routes')])
      watched[1]!.fail(new Error('EPERM'))
      expect(errors).toEqual(['app: System limit for number of file watchers reached', 'routes: EPERM'])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('the default folders', () => {
    expect(WATCHED_FOLDERS).toEqual(['app', 'bootstrap', 'config', 'lang', 'resources/lang', 'resources/views', 'routes'])
  })
})

// The runtime's own fs.watch on a real folder: Node's and Bun's recursive watchers, new folders included.
describe('watchFiles on the file system', { timeout: 20_000 }, () => {
  test('reports edits, new files in new folders and the env file, and nothing for ignored files', async () => {
    const base = mkdtempSync(join(tmpdir(), 'oriel-watch-'))
    const batches: string[][] = []
    mkdirSync(join(base, 'app/Http'), { recursive: true })
    mkdirSync(join(base, 'storage/logs'), { recursive: true })
    mkdirSync(join(base, 'resources/js'), { recursive: true })
    writeFileSync(join(base, 'app/Http/Kernel.ts'), 'export {}\n')
    writeFileSync(join(base, '.env'), 'A=1\n')
    const watcher = watchFiles(base, (files) => batches.push(files), { debounce: 50 })
    try {
      await sleep(300)
      writeFileSync(join(base, 'storage/logs/oriel.log'), 'line\n')
      writeFileSync(join(base, 'resources/js/app.ts'), 'export {}\n')
      writeFileSync(join(base, 'app/Http/.Kernel.ts.swp'), 'x')
      writeFileSync(join(base, '.env.example'), 'A=\n')
      await sleep(500)
      expect(batches).toEqual([])

      writeFileSync(join(base, 'app/Http/Kernel.ts'), 'export const changed = true\n')
      await vi.waitFor(() => expect(batches.flat()).toContain('app/Http/Kernel.ts'), { timeout: 5000, interval: 50 })

      mkdirSync(join(base, 'app/Models/Concerns'), { recursive: true })
      await sleep(300)
      writeFileSync(join(base, 'app/Models/Concerns/HasSlug.ts'), 'export {}\n')
      await vi.waitFor(() => expect(batches.flat()).toContain('app/Models/Concerns/HasSlug.ts'), { timeout: 5000, interval: 50 })

      writeFileSync(join(base, '.env'), 'A=2\n')
      await vi.waitFor(() => expect(batches.flat()).toContain('.env'), { timeout: 5000, interval: 50 })
      expect(batches.flat().filter((file) => !file.startsWith('app/') && file !== '.env')).toEqual([])
    } finally {
      watcher.close()
      rmSync(base, { recursive: true, force: true })
    }
  })
})
