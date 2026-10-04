import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@inertiajs/core'
import { oriel } from '@orieljs/vite'
import { build, createServer, defaultClientConditions, defaultExternalConditions, defaultServerConditions, type InlineConfig } from 'vite'

export type SsrFramework = 'react' | 'vue' | 'svelte' | 'solid'

const TESTS = join(import.meta.dirname, '..', '..')

/** Each adapter's conformance page Conformance/Other, the adapter package, its page extension and the app's JSX settings. */
export const ADAPTERS: Record<SsrFramework, { pkg: string; page: string; extension: string; jsx?: Record<string, string> }> = {
  react: { pkg: '@orieljs/inertia-react', page: join(TESTS, 'InertiaReact/pages/Other.tsx'), extension: '.tsx', jsx: { jsx: 'react-jsx', jsxImportSource: 'react' } },
  vue: { pkg: '@orieljs/inertia-vue', page: join(TESTS, 'InertiaVue/pages/Other.vue'), extension: '.vue' },
  svelte: { pkg: '@orieljs/inertia-svelte', page: join(TESTS, 'InertiaSvelte/pages/Other.svelte'), extension: '.svelte' },
  solid: { pkg: '@orieljs/inertia-solid', page: join(TESTS, 'InertiaSolid/pages/Other.tsx'), extension: '.tsx', jsx: { jsx: 'preserve', jsxImportSource: 'solid-js' } },
}

/** The page the Oriel server sends for /other (version '1': tests/InertiaSvelte/fixtures/other.ssr.html is rendered from it). */
export const OTHER_PAGE = {
  component: 'Conformance/Other',
  props: { title: 'Other page', auth: { user: { name: 'Ann' } }, errors: {} },
  url: '/other',
  version: '1',
  flash: {},
} as unknown as Page

/**
 * The resources/js entry an app has: the route table (what resources/js/oriel/routes.ts does), then createInertiaApp
 * with the pages shorthand. @orieljs/vite wraps the call in the adapter's SSR bootstrap for an SSR build.
 */
export function entrySource(framework: SsrFramework): string {
  return [
    "import { defineRoutes } from '@orieljs/inertia-client'",
    `import { createInertiaApp } from '${ADAPTERS[framework].pkg}'`,
    '',
    "defineRoutes({ home: { uri: '/', methods: ['GET', 'HEAD'] } })",
    '',
    "createInertiaApp({ pages: './pages' })",
    '',
  ].join('\n')
}

/** A throwaway app inside tests/ (so the monorepo's packages resolve), with the adapter's Other page. */
export function makeApp(framework: SsrFramework): string {
  const dir = mkdtempSync(join(TESTS, 'Integration', `.tmp-app-ssr-${framework}-`))
  const pages = join(dir, 'resources', 'js', 'pages', 'Conformance')
  mkdirSync(pages, { recursive: true })
  cpSync(ADAPTERS[framework].page, join(pages, `Other${ADAPTERS[framework].extension}`))
  writeFileSync(join(dir, 'resources', 'js', 'ssr.ts'), entrySource(framework))
  // The app's own tsconfig: its JSX settings, not the monorepo's Oriel JSX.
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { ...ADAPTERS[framework].jsx } }) + '\n')
  return dir
}

export const removeApp = (dir: string): void => rmSync(dir, { recursive: true, force: true })

/**
 * Vite settings the monorepo needs on top of an app's: workspace packages resolve to their TypeScript sources
 * ('oriel-source'), and externalized packages keep Vite's default conditions next to it.
 */
export function monorepoConfig(dir: string): InlineConfig {
  return {
    root: dir,
    envDir: dir,
    configFile: false,
    logLevel: 'silent',
    resolve: { conditions: ['oriel-source', ...defaultClientConditions] },
    ssr: { resolve: { conditions: ['oriel-source', ...defaultServerConditions], externalConditions: ['oriel-source', ...defaultExternalConditions] } },
  }
}

/** Runs `run` with NODE_ENV set, as the vite CLI does (Vitest sets it to 'test'; Vite derives import.meta.env.PROD from it). */
export async function withNodeEnv<T>(value: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env.NODE_ENV
  process.env.NODE_ENV = value
  try {
    return await run()
  } finally {
    process.env.NODE_ENV = previous
  }
}

/** `vite build --ssr` through @orieljs/vite: writes bootstrap/ssr/ssr.js. */
export async function buildSsr(dir: string, framework: SsrFramework): Promise<string> {
  await withNodeEnv('production', () =>
    build({
      ...monorepoConfig(dir),
      mode: 'production',
      build: { ssr: true },
      plugins: [oriel({ input: 'resources/js/ssr.ts', ssr: 'resources/js/ssr.ts', framework, types: false, refresh: false })],
    }),
  )
  return join(dir, 'bootstrap', 'ssr', 'ssr.js')
}

export interface SsrServer {
  render(page: Page): Promise<{ head: string[]; body: string }>
  close(): Promise<void>
}

const SSR_URL = 'http://127.0.0.1:13714'

/** Runs the bundle the way production does (`node bootstrap/ssr/ssr.js`): Inertia's SSR server on port 13714. */
export async function startSsrServer(bundle: string): Promise<SsrServer> {
  if (await fetch(`${SSR_URL}/health`).then(() => true, () => false)) throw new Error(`Another SSR server is running on ${SSR_URL}; stop it first.`)
  const child = spawn(process.execPath, [bundle], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'production' } })
  let output = ''
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  await new Promise<void>((resolve, reject) => {
    const collect = (chunk: Buffer) => {
      output += chunk.toString()
      if (output.includes('Inertia SSR server started.')) resolve()
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.once('exit', (code) => reject(new Error(`The SSR server exited with ${code}:\n${output}`)))
  })
  return {
    async render(page) {
      const response = await fetch(`${SSR_URL}/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(page) })
      if (!response.ok) throw new Error(`SSR render failed (${response.status}): ${await response.text()}\n${output}`)
      return (await response.json()) as { head: string[]; body: string }
    },
    async close() {
      child.kill()
      await exited
    },
  }
}

/** The SSR entry as `vite dev` serves it (what @inertiajs/vite's /__inertia_ssr endpoint loads): Oriel's dev SSR. */
export async function devSsrRenderer(dir: string, framework: SsrFramework): Promise<{ render(page: Page): Promise<{ head: string[]; body: string }>; close(): Promise<void> }> {
  const vite = await createServer({
    ...monorepoConfig(dir),
    mode: 'development',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    plugins: [oriel({ input: 'resources/js/ssr.ts', ssr: 'resources/js/ssr.ts', framework, types: false, refresh: false })],
  })
  const entry = (await vite.ssrLoadModule('/resources/js/ssr.ts')) as { default: (page: Page) => Promise<{ head: string[]; body: string }> }
  return { render: (page) => entry.default(page), close: () => vite.close() }
}

/** `vite build --mode development` of the client entry (resources/js/ssr.ts doubles as it): the framework's development browser build is bundled in. */
export async function buildDevClient(dir: string, framework: SsrFramework): Promise<string> {
  await withNodeEnv('development', () =>
    build({
      ...monorepoConfig(dir),
      mode: 'development',
      build: { outDir: 'public/build', manifest: 'manifest.json', minify: false, modulePreload: false },
      plugins: [oriel({ input: 'resources/js/ssr.ts', ssr: false, framework, types: false, refresh: false })],
    }),
  )
  const manifest = JSON.parse(readFileSync(join(dir, 'public', 'build', 'manifest.json'), 'utf8')) as Record<string, { file: string }>
  return join(dir, 'public', 'build', manifest['resources/js/ssr.ts']!.file)
}
