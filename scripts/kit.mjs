#!/usr/bin/env node
// Composes a starter kit (or a comma-separated list of template layers) into <dir> and installs it against the
// tarballs in .oriel-packs/ (run scripts/pack-local.mjs first): pnpm install, .env, key:generate, migrate. For local
// work on the kit layers.
// Usage: node scripts/kit.mjs <kit|layer,layer,...> <dir> [--runtime=bun]
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { composeKit, kitAllowBuilds, writeTree } from '../src/Oriel/CreateApp/compose.ts'
import { KITS } from '../src/Oriel/CreateApp/kits.ts'

const root = join(import.meta.dirname, '..')
const templates = join(root, 'src/Oriel/CreateApp/templates')
const [kit, target, ...options] = process.argv.slice(2)
const runtime = options.includes('--runtime=bun') ? 'bun' : 'node'
// A kit name stands for its layers; anything else is a comma-separated list of folders under templates/.
const layers = kit === undefined ? [] : Object.hasOwn(KITS, kit) ? KITS[kit] : kit.split(',')
const unknown = layers.filter((name) => name === '' || !existsSync(join(templates, name)) || !statSync(join(templates, name)).isDirectory())
if (!kit || !target || unknown.length > 0) {
  if (unknown.length > 0) console.error(`Unknown layer${unknown.length > 1 ? 's' : ''}: ${unknown.map((name) => `"${name}"`).join(', ')} (no folder under ${templates}).`)
  console.error(`Usage: node scripts/kit.mjs <${Object.keys(KITS).join('|')}|layer,layer,...> <dir> [--runtime=bun]`)
  process.exit(1)
}
const dir = resolve(target)
if (existsSync(dir) && readdirSync(dir).length > 0) {
  console.error(`${dir} is not empty.`)
  process.exit(1)
}
const packs = join(root, '.oriel-packs')
const tarballs = existsSync(packs) ? readdirSync(packs).filter((file) => /^orieljs-.+\.tgz$/.test(file)) : []
if (tarballs.length === 0) {
  console.error('No @orieljs tarballs in .oriel-packs: run node scripts/pack-local.mjs first.')
  process.exit(1)
}

const catalog = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies
const { version } = JSON.parse(readFileSync(join(root, 'src/Oriel/Framework/package.json'), 'utf8'))
writeTree(composeKit({ templates, layers, catalog, version }), dir)
// npm never packs .gitignore files, so the templates store them as _gitignore.
for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
  if (basename(file) === '_gitignore') renameSync(join(dir, file), join(dir, dirname(file), '.gitignore'))
}

// Every @orieljs/* package comes from its tarball, also as a dependency of another one.
const overrides = Object.fromEntries(tarballs.map((file) => [`@orieljs/${file.replace(/^orieljs-/, '').replace(/-\d+\.\d+\.\d+.*\.tgz$/, '')}`, `file:${join(packs, file)}`]))
const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
for (const key of ['dependencies', 'devDependencies']) {
  for (const name of Object.keys(manifest[key] ?? {})) if (overrides[name]) manifest[key][name] = overrides[name]
}
writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
// pnpm-workspace.yaml also stops pnpm from treating the app as part of an enclosing workspace. The install-script
// allow-list is the layers' (layer.json allowBuilds), as the installer writes it.
const yaml = (name, map) => {
  const entries = Object.entries(map)
  if (entries.length === 0) return `${name}: {}`
  return `${name}:\n${entries.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join('\n')}`
}
writeFileSync(join(dir, 'pnpm-workspace.yaml'), `${yaml('allowBuilds', kitAllowBuilds(templates, layers))}\n${yaml('overrides', overrides)}\n`)

const run = (command, args) => execFileSync(command, args, { cwd: dir, stdio: 'inherit' })
run('pnpm', ['install'])
// APP_NAME from the folder, as the installer writes it from the app's name: a test that assumes "Oriel" fails here too.
const appName = /^[\w.-]+$/.test(basename(dir)) ? basename(dir) : JSON.stringify(basename(dir))
writeFileSync(join(dir, '.env'), readFileSync(join(dir, '.env.example'), 'utf8').replace(/^APP_NAME=.*$/m, `APP_NAME=${appName}`))
run(runtime, ['oriel', 'key:generate'])
run(runtime, ['oriel', 'migrate', '--force'])
console.log(`The ${layers.join(' + ')} app is ready in ${dir}.`)
