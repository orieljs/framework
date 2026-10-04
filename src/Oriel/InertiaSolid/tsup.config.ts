import { defineConfig } from 'tsup'

// Built against its own tsconfig (DOM lib, no Node types). Dependencies and peers stay external.
export default defineConfig({
  entry: ['index.ts', 'server.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
  platform: 'neutral',
  tsconfig: './tsconfig.json',
})
