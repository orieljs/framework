import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import type { Plugin } from 'vite'

/** The tsconfig Analog compiles the app's Angular code with (Analog's own default is tsconfig.app.json). */
export const ANGULAR_TSCONFIG = 'resources/js/tsconfig.json'

interface Babel {
  transformAsync(code: string, options: Record<string, unknown>): Promise<{ code?: string | null; map?: unknown } | null>
}

interface Linker {
  babel: Babel
  plugin: unknown
}

/** The Angular linker and Babel, from the app's @angular/compiler-cli (Analog needs it installed anyway). */
async function loadLinker(root: string): Promise<Linker> {
  const app = createRequire(join(root, 'package.json'))
  const compilerCli = createRequire(app.resolve('@angular/compiler-cli/package.json'))
  const babel = compilerCli('@babel/core') as Babel
  const cli = (await import(pathToFileURL(app.resolve('@angular/compiler-cli')).href)) as {
    NodeJSFileSystem: new () => object
    ConsoleLogger: new (level: number) => object
    LogLevel: { warn: number }
  }
  const { createEs2015LinkerPlugin } = (await import(pathToFileURL(app.resolve('@angular/compiler-cli/linker/babel')).href)) as {
    createEs2015LinkerPlugin(options: object): unknown
  }
  const plugin = createEs2015LinkerPlugin({ fileSystem: new cli.NodeJSFileSystem(), logger: new cli.ConsoleLogger(cli.LogLevel.warn), linkerJitMode: false })
  return { babel, plugin }
}

/**
 * Links partially compiled Angular libraries (ɵɵngDeclare* calls, as in @orieljs/inertia-angular's dist) in builds.
 * Analog's optimizer links modules under fesm20… paths (Angular Package Format bundles); partially compiled code
 * elsewhere (such as a library's plain ESM dist) needs this linker, or it would need the JIT compiler, which a
 * production build leaves out, so the page stays empty ("JIT compiler unavailable"). `vite dev` compiles them JIT.
 */
export function angularLinker(): Plugin {
  let root = process.cwd()
  let linker: Promise<Linker> | undefined
  return {
    name: 'oriel:angular-linker',
    apply: 'build',
    configResolved(config) {
      root = config.root
    },
    async transform(code, id) {
      const file = id.split('?')[0]!
      if (!/\.[cm]?js$/.test(file) || file.includes('/fesm20') || !code.includes('ɵɵngDeclare')) return undefined
      linker ??= loadLinker(root)
      let loaded: Linker
      try {
        loaded = await linker
      } catch (error) {
        this.error(`Linking Angular code needs @angular/compiler-cli in the app (a devDependency): ${error instanceof Error ? error.message : String(error)}`)
      }
      const result = await loaded.babel.transformAsync(code, { filename: file, sourceMaps: true, compact: false, configFile: false, babelrc: false, plugins: [loaded.plugin] })
      return result?.code == null ? undefined : { code: result.code, map: result.map as never }
    },
  }
}

/**
 * Fails early when the app's Angular tsconfig sets `noEmit`: Analog's compiler then emits empty modules, and the build
 * "succeeds" with an empty app.js. (Type-check with `ngc -p resources/js/tsconfig.json --noEmit` instead.)
 */
export function angularTsconfig(tsconfig: unknown): Plugin {
  return {
    name: 'oriel:angular-tsconfig',
    configResolved(config) {
      if (typeof tsconfig !== 'string') return
      const file = resolve(config.root, tsconfig)
      if (!existsSync(file)) return
      const read = ts.readConfigFile(file, (path) => ts.sys.readFile(path))
      const parsed = ts.parseJsonConfigFileContent(read.config ?? {}, ts.sys, dirname(file))
      if (parsed.options.noEmit === true) {
        throw new Error(
          `@orieljs/vite: ${tsconfig} sets "noEmit", so Analog's Angular compiler would emit empty modules. Remove it ` +
            `(type-check with \`ngc -p ${tsconfig} --noEmit\` instead).`,
        )
      }
    },
  }
}
