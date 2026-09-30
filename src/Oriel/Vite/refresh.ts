import { existsSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import type { Plugin } from 'vite'

/** Server-side files whose change needs a full page reload (Laravel's refreshPaths, Oriel layout). */
export const REFRESH_PATHS = ['app/Live/**', 'lang/**', 'resources/lang/**', 'resources/views/**', 'routes/**']

/** '**' matches any depth, '*' one segment. */
function globToRegExp(glob: string): RegExp {
  const source = glob
    .split('/')
    .map((segment) => (segment === '**' ? '.*' : segment.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')))
    .join('/')
  return new RegExp(`^${source.replace(/\/\.\*$/, '(?:/.*)?')}$`)
}

/** Full-page reload when a watched server file changes (vite-plugin-full-reload, in a few lines). */
export function refreshPlugin(paths: string[]): Plugin {
  const patterns = paths.map(globToRegExp)
  return {
    name: 'oriel:refresh',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      const folders = [...new Set(paths.map((path) => path.split('/')[0]!))].map((folder) => resolve(root, folder)).filter((folder) => existsSync(folder))
      server.watcher.add(folders)
      const reload = (file: string) => {
        const path = relative(root, file).split('\\').join('/')
        if (patterns.some((pattern) => pattern.test(path))) server.hot.send({ type: 'full-reload', path: '*' })
      }
      server.watcher.on('add', reload)
      server.watcher.on('change', reload)
    },
  }
}
