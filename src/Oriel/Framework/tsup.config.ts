import { defineConfig } from 'tsup'

// Published as one self-contained package, like laravel/framework: the other @orieljs/* components
// are inlined into this bundle (code and type declarations). Only real npm deps stay external.
export default defineConfig({
  entry: ['index.ts', 'contracts.ts', 'testing.ts', 'jsx-runtime.ts'],
  format: ['esm'],
  // Inlines sibling declarations via each package's top-level `types` (./dist/index.d.ts).
  // customConditions is cleared for the declaration build only, so it reads those built .d.ts files
  // instead of resolving `oriel-source` (the JS build still bundles the component sources).
  // `paths` sends every @orieljs/* import through this package's own links, which TypeScript resolves to the real
  // files, so each component's declarations are inlined once (one Collection class), not once per importing package.
  // The contracts' declarations name Token through '@orieljs/framework/contracts': that is this package's entry.
  dts: {
    resolve: [/^@orieljs\//],
    compilerOptions: {
      customConditions: [],
      paths: { '@orieljs/framework/contracts': ['./contracts.ts'], '@orieljs/*': ['./node_modules/@orieljs/*'] },
    },
  },
  noExternal: [/^@orieljs\//],
  clean: true,
  sourcemap: true,
  target: 'es2023',
  // Limits the declaration program to the entries: the base config has no `include`, so tsup's
  // dts plugin would otherwise add every .d.ts under the repo root as a root file.
  tsconfig: './tsconfig.build.json',
})
