import { defineConfig } from 'tsup'

// The create-oriel-app CLI: one ESM file with a shebang. Everything it imports is bundled (@clack/prompts and its
// dependencies), so the published package has no runtime dependencies.
export default defineConfig({
  entry: ['index.ts'],
  format: ['esm'],
  dts: false,
  clean: true,
  sourcemap: false,
  target: 'node22',
  platform: 'node',
  noExternal: [/.*/],
  banner: { js: '#!/usr/bin/env node' },
  tsconfig: '../../../tsconfig.base.json',
})
