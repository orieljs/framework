import { oriel } from '@orieljs/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tailwindcss(),
    oriel({
      framework: 'vue',
      // Absolute URLs in templates (<img src="/favicon.svg">) are files in public/, served as they are, not imports.
      frameworkOptions: { template: { transformAssetUrls: { base: null, includeAbsolute: false } } },
      input: ['resources/css/app.css', 'resources/js/app.ts'],
      ssr: 'resources/js/ssr.ts',
      obfuscate: true,
    }),
  ],
})
