import { defineConfig } from 'tsup'

// Browser code: built against its own tsconfig (DOM lib, no Node types), so a Node API can't slip in.
export default defineConfig({
  entry: ['index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
  platform: 'browser',
  external: ['@inertiajs/core'],
  tsconfig: './tsconfig.json',
})
