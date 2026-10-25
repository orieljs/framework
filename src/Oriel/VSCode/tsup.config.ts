import { defineConfig } from 'tsup'

// The extension: one CommonJS file for VS Code's extension host. `vscode` is the host's; everything else is bundled,
// typescript included (it parses the open files, whatever version the app has or lacks), and minified, as the host
// reads the whole file when the extension starts.
export default defineConfig({
  entry: { extension: 'editor/extension.ts' },
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  dts: false,
  clean: true,
  sourcemap: false,
  minify: true,
  target: 'node20',
  platform: 'node',
  external: ['vscode'],
  noExternal: [/^(?!vscode$).*/],
  tsconfig: '../../../tsconfig.base.json',
})
