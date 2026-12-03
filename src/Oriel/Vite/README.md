# @orieljs/vite

The Oriel Vite plugin, as `laravel-vite-plugin`: it builds the app's assets, runs the dev server with hot reloading, sets up the Inertia framework and its server-side rendering entry, and generates the page and route types. Apps install it as a development dependency, next to Vite.

```bash
npm install -D @orieljs/vite vite @vitejs/plugin-react @tailwindcss/vite tailwindcss
```

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tailwindcss(),
    oriel({ framework: 'react', input: ['resources/css/app.css', 'resources/js/app.tsx'], ssr: 'resources/js/ssr.tsx' }),
  ],
})
```

`oriel({ input, framework })` takes the entry points and the Inertia framework (`react`, `vue`, `svelte`, `solid` or `angular`), and loads that framework's own Vite plugin, which the app installs beside it: `@vitejs/plugin-react`, `@vitejs/plugin-vue`, `@sveltejs/vite-plugin-svelte`, `vite-plugin-solid` or `@analogjs/vite-plugin-angular`. An app without Inertia, such as a Live app, leaves out `framework`. On the server, `vite()` writes the script and style tags, from the dev server or from the build's manifest.

Documentation: https://orieljs.vercel.app/docs/vite

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
