import { defineConfig } from 'tsup'

// Published as one self-contained package, like laravel/framework: the other @orieljs/* components
// are inlined into this bundle (code and type declarations). Only real npm deps stay external.
export default defineConfig({
  entry: ['index.ts', 'contracts.ts', 'testing.ts', 'jsx-runtime.ts'],
  format: ['esm'],
  // Inlines sibling declarations via each package's top-level `types` (./dist/index.d.ts).
  // customConditions is cleared for the declaration build only, so it reads those built .d.ts files
  // instead of resolving `oriel-source` (the JS build still bundles the component sources).
  dts: { resolve: [/^@orieljs\//], compilerOptions: { customConditions: [] } },
  noExternal: [/^@orieljs\//],
  clean: true,
  sourcemap: true,
  target: 'es2023',
  // Limits the declaration program to the entries: the base config has no `include`, so tsup's
  // dts plugin would otherwise add every .d.ts under the repo root as a root file.
  tsconfig: './tsconfig.build.json',
})
