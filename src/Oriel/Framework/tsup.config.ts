import { defineConfig } from 'tsup'

// Published as one self-contained package, like laravel/framework: the other @orieljs/* components
// are inlined into this bundle (code and type declarations). Only real npm deps stay external.
export default defineConfig({
  entry: ['index.ts', 'contracts.ts'],
  format: ['esm'],
  // Inlines sibling declarations via each package's top-level `types` (./dist/index.d.ts).
  dts: { resolve: [/^@orieljs\//] },
  noExternal: [/^@orieljs\//],
  clean: true,
  sourcemap: true,
  target: 'es2023',
  tsconfig: '../../../tsconfig.base.json',
})
