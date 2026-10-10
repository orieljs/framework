import { defineConfig } from 'tsup'

// The @orieljs/create bin: one ESM file with a shebang. It imports node:* only and finds create-oriel-app (its one
// dependency, at the same version) at run time.
export default defineConfig({
  entry: ['index.ts'],
  format: ['esm'],
  dts: false,
  clean: true,
  sourcemap: false,
  target: 'node22',
  platform: 'node',
  banner: { js: '#!/usr/bin/env node' },
  tsconfig: '../../../tsconfig.base.json',
})
