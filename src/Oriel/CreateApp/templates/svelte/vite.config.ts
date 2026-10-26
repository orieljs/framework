import { oriel } from '@orieljs/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tailwindcss(),
    oriel({ framework: 'svelte', input: ['resources/css/app.css', 'resources/js/app.ts'], ssr: 'resources/js/ssr.ts', obfuscate: true }),
  ],
})
