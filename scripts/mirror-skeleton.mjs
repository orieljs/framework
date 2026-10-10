#!/usr/bin/env node
// Writes the application skeleton (templates/base, composed) into a checkout of orieljs/oriel, its mirror:
// .gitignore names, versions filled, pnpm-workspace.yaml with base's install-script allow-list, and this repository's
// LICENSE and NOTICE (generated apps carry neither). Tracked files that base no longer has are deleted, except
// pnpm-lock.yaml; untracked and ignored files (node_modules, .env, the SQLite database) are left alone.
// Usage: node scripts/mirror-skeleton.mjs <checkout of orieljs/oriel>
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { composeKit, kitAllowBuilds, writeTree } from '../src/Oriel/CreateApp/compose.ts'

const root = join(import.meta.dirname, '..')
const target = process.argv[2]
if (!target) {
  console.error('Usage: node scripts/mirror-skeleton.mjs <checkout of orieljs/oriel>')
  process.exit(1)
}
const dir = resolve(target)
if (!existsSync(join(dir, '.git'))) {
  console.error(`${dir} is not a git checkout.`)
  process.exit(1)
}
// The framework repository is a git checkout too, and every tracked file base doesn't have would be deleted.
if (existsSync(join(dir, 'src/Oriel'))) {
  console.error(`${dir} holds src/Oriel: that is the framework repository, not a checkout of orieljs/oriel.`)
  process.exit(1)
}

const templates = join(root, 'src/Oriel/CreateApp/templates')
const catalog = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies
const { version } = JSON.parse(readFileSync(join(root, 'src/Oriel/Framework/package.json'), 'utf8'))
const composed = composeKit({ templates, layers: ['base'], catalog, version })
const tree = new Map([...composed].map(([path, file]) => [path.replace(/(^|\/)_gitignore$/, '$1.gitignore'), file]))

for (const name of ['LICENSE', 'NOTICE']) tree.set(name, { contents: readFileSync(join(root, name)), mode: 0o644 })
const { name, private: isPrivate, type, ...rest } = JSON.parse(tree.get('package.json').contents.toString('utf8'))
const manifest = { name, private: isPrivate, type, license: 'Apache-2.0', ...rest }
tree.set('package.json', { contents: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), mode: 0o644 })
const allowBuilds = Object.entries(kitAllowBuilds(templates, ['base'])).map(([dependency, allowed]) => `  ${dependency}: ${allowed}`)
tree.set('pnpm-workspace.yaml', { contents: Buffer.from(`allowBuilds:\n${allowBuilds.join('\n')}\n`), mode: 0o644 })

const tracked = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const removed = tracked.filter((path) => !tree.has(path) && path !== 'pnpm-lock.yaml')
for (const path of removed) rmSync(join(dir, path), { force: true })
writeTree(tree, dir)

console.log(`Wrote the skeleton (${tree.size} files, @orieljs/framework ^${version}) into ${dir}.`)
if (removed.length > 0) console.log(`Removed: ${removed.join(', ')}`)
console.log(`Review with git -C ${dir} diff. Once ${version} is published, run pnpm install there to refresh pnpm-lock.yaml.`)
