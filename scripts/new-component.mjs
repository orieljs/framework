#!/usr/bin/env node
import { access, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const [, , name, ...deps] = process.argv
if (!name || !/^[A-Z][A-Za-z]+$/.test(name)) {
  console.error('Usage: node scripts/new-component.mjs <StudlyName> [@orieljs/dep ...]')
  process.exit(1)
}

const root = process.env.ORIEL_ROOT ?? process.cwd()
const dir = join(root, 'src/Oriel', name)
const exists = await access(dir).then(() => true, () => false)
if (exists) {
  console.error(`${dir} already exists`)
  process.exit(1)
}

// Every @orieljs/* package is released at the same version as @orieljs/framework (changesets "fixed" group).
const frameworkManifest = join(root, 'src/Oriel/Framework/package.json')
const version = await readFile(frameworkManifest, 'utf8').then((json) => JSON.parse(json).version, () => '0.0.0')

const pkg = {
  // InertiaReact -> @orieljs/inertia-react
  name: `@orieljs/${name.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase()}`,
  version,
  description: `The Oriel ${name} component.`,
  type: 'module',
  license: 'Apache-2.0',
  homepage: 'https://orieljs.vercel.app',
  sideEffects: false,
  repository: { type: 'git', url: 'git+https://github.com/orieljs/framework.git', directory: `src/Oriel/${name}` },
  engines: { node: '>=22' },
  // Top-level types for resolvers that ignore `exports` (e.g. declaration bundling in @orieljs/framework).
  types: './dist/index.d.ts',
  exports: { '.': { 'oriel-source': './index.ts', types: './dist/index.d.ts', import: './dist/index.js' } },
  publishConfig: { access: 'public', exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } } },
  files: ['dist', 'LICENSE', 'NOTICE'],
  scripts: { build: 'tsup && node ../../../scripts/copy-license.mjs' },
  dependencies: Object.fromEntries(deps.map((d) => [d, 'workspace:*'])),
}

const tsup = `import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2023',
  tsconfig: '../../../tsconfig.base.json',
})
`

await mkdir(dir, { recursive: true })
await mkdir(join(root, 'tests', name), { recursive: true })
await writeFile(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
await writeFile(join(dir, 'tsup.config.ts'), tsup)
await writeFile(join(dir, 'index.ts'), 'export {}\n')

// Register in root package.json if it exists
const rootPkgPath = join(root, 'package.json')
const rootPkgExists = await access(rootPkgPath).then(() => true, () => false)
if (rootPkgExists) {
  const rootPkgContent = await readFile(rootPkgPath, 'utf8')
  const rootPkg = JSON.parse(rootPkgContent)
  if (!rootPkg.devDependencies) {
    rootPkg.devDependencies = {}
  }
  rootPkg.devDependencies[pkg.name] = 'workspace:*'
  // Sort devDependencies alphabetically
  rootPkg.devDependencies = Object.fromEntries(
    Object.entries(rootPkg.devDependencies).sort(([a], [b]) => a.localeCompare(b))
  )
  await writeFile(rootPkgPath, JSON.stringify(rootPkg, null, 2) + '\n')
}

console.log(`Created ${pkg.name} in ${dir}`)
