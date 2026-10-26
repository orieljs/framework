#!/usr/bin/env node
// Builds the monorepo and packs the packages a generated app installs, plus the installers (create-oriel-app and
// @orieljs/create), into .oriel-packs/ (scripts/kit.mjs and pnpm e2e point apps at these tarballs).
// Usage: node scripts/pack-local.mjs [--no-build] [--out=<dir>]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** src/Oriel folders whose packages an app (or an installer) needs: Obfuscate is @orieljs/vite's dependency. */
export const APP_PACKAGES = ['Framework', 'Vite', 'Obfuscate', 'InertiaClient', 'InertiaReact', 'InertiaVue', 'InertiaSvelte', 'InertiaSolid', 'InertiaAngular', 'LiveClient', 'CreateApp', 'Create']

const root = join(import.meta.dirname, '..')
const args = process.argv.slice(2)
const out = resolve(root, args.find((arg) => arg.startsWith('--out='))?.slice('--out='.length) ?? '.oriel-packs')

if (!args.includes('--no-build')) execFileSync('pnpm', ['build'], { cwd: root, stdio: 'inherit' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const name of APP_PACKAGES) {
  execFileSync('pnpm', ['pack', '--pack-destination', out], { cwd: join(root, 'src/Oriel', name), stdio: ['ignore', 'ignore', 'inherit'] })
}
console.log(readdirSync(out).sort().join('\n'))
