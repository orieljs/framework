# @orieljs/obfuscate

Scrambles the class names of an Oriel app's production build: `items-center` becomes `k3vq`, in the built CSS, the HTML
the app sends and its browser code, so the page gives nothing away about how it is styled. `@orieljs/vite` uses it
when its `obfuscate` option is on, as it is in every starter kit, and writes the names it chose to
`bootstrap/cache/classes.json`; Oriel then renames the classes in the HTML it sends. Development builds keep the names
you wrote.

```bash
npm install @orieljs/vite
```

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [oriel({ input: ['resources/css/app.css', 'resources/js/app.ts'], obfuscate: true })],
})
```

Documentation: https://orieljs.vercel.app/docs/vite

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
