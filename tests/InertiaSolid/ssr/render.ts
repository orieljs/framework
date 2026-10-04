import type { InertiaAppSSRResponse, Page } from '@inertiajs/core'
import { createServer, type ViteDevServer } from 'vite'
import solid from 'vite-plugin-solid'
import { conditions } from '../../InertiaClient/conformance/projects'

/**
 * A Vite server in SSR mode, like `vite build --ssr` of an app: Solid compiles the pages for the server and
 * solid-js resolves to its server build (Node conditions), separately from this test project's browser build.
 */
export async function ssrRenderer(): Promise<{ render(page: Page): Promise<InertiaAppSSRResponse>; close(): Promise<void> }> {
  const vite: ViteDevServer = await createServer({
    root: import.meta.dirname,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    plugins: [solid({ ssr: true })],
    // 'node' too: externalized packages resolve with these conditions only, and without it solid-js/web would be
    // its browser build.
    ssr: { resolve: { conditions, externalConditions: ['node', 'oriel-source'] } },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  const entry = (await vite.ssrLoadModule('./entry.ts')) as { default: (page: Page) => Promise<InertiaAppSSRResponse> }
  return { render: (page) => entry.default(page), close: () => vite.close() }
}
