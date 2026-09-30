import { defineConfig } from 'tsup'

// A Node-only dev tool: vite, typescript and the framework plugins stay external.
export default defineConfig({
  entry: ['index.ts', 'types.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2023',
  platform: 'node',
  tsconfig: '../../../tsconfig.base.json',
})
