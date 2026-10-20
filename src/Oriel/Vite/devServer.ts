import type { AddressInfo } from 'node:net'
import type { ResolvedConfig, UserConfig } from 'vite'

/** laravel-vite-plugin's placeholder: served modules have it swapped for the dev server URL. */
export const PLACEHOLDER_ORIGIN = 'http://__oriel_vite_placeholder__.test'

/** The URL the backend's pages load assets from: server.origin, else the HMR/server host and port. */
export function resolveDevServerUrl(address: AddressInfo, config: ResolvedConfig, userConfig: UserConfig): string {
  if (typeof userConfig.server?.origin === 'string' && userConfig.server.origin !== '') return userConfig.server.origin
  const hmr = typeof config.server.hmr === 'object' ? config.server.hmr : undefined
  const protocol = hmr?.protocol !== undefined ? (hmr.protocol === 'wss' ? 'https' : 'http') : config.server.https ? 'https' : 'http'
  const configHost = typeof config.server.host === 'string' ? config.server.host : undefined
  const family = address.family as string | number
  const serverAddress = family === 'IPv6' || family === 6 ? `[${address.address}]` : address.address
  const host = hmr?.host ?? configHost ?? serverAddress
  const port = hmr?.clientPort ?? address.port
  return `${protocol}://${host}:${port}`
}

/** The page the dev server shows at /index.html: the app is served by Oriel, not by Vite. */
export function devServerIndex(appUrl: string | undefined): string {
  const url = appUrl === undefined || appUrl === '' ? 'undefined' : appUrl.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Oriel Vite</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #111014; color: #e8e6ee; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    main { max-width: 36rem; padding: 2rem; line-height: 1.6; }
    code { color: #b69cff; }
  </style>
</head>
<body>
  <main>
    <h1>Oriel Vite</h1>
    <p>This is the Vite development server that provides Hot Module Replacement for your Oriel application.</p>
    <p>To access your Oriel application, run the Oriel development server: <code>node oriel serve --watch</code>.</p>
    <p>Your application's configured APP_URL is: <code>${url}</code></p>
  </main>
</body>
</html>
`
}
