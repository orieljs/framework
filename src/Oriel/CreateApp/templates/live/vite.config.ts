import { oriel } from '@orieljs/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  // No `framework`: Live components render on the server, and resources/js/app.ts starts the browser runtime.
  plugins: [tailwindcss(), oriel({ input: ['resources/css/app.css', 'resources/js/app.ts'], obfuscate: true })],
})
