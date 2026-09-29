import { defineConfig } from 'tsup'

const shared = {
  format: ['esm'] as ['esm'],
  sourcemap: true,
  target: 'es2023',
  tsconfig: '../../../tsconfig.base.json',
}

// The declarations are built per entry so each .d.ts is self-contained (a shared declaration chunk can't be
// inlined into the framework package's bundled types).
export default defineConfig([
  { ...shared, entry: ['index.ts', 'jsx-runtime.ts'], clean: true },
  { ...shared, entry: ['index.ts'], dts: { only: true } },
  { ...shared, entry: ['jsx-runtime.ts'], dts: { only: true } },
])
