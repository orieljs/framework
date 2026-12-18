#!/usr/bin/env node
// Checks that an app made by an earlier release's installer moves to a new release: the installer from npm makes the
// app, its @orieljs packages are moved to the new release as the upgrade guide says (its tarballs before publishing, npm
// after), then it migrates, builds and passes its own tests.
// Usage: node scripts/installer-check.mjs --from <version> (--packs <dir> | --to <version>) [--kit live|react|…|api]
//   --packs: the new release's tarballs (node scripts/pack-local.mjs), before publishing.
//   --to: the new release on npm, after publishing: each @orieljs package is installed at that exact version.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { from: { type: 'string' }, packs: { type: 'string' }, to: { type: 'string' }, kit: { type: 'string', default: 'live' }, keep: { type: 'boolean', default: false } },
})
if (values.from === undefined || (values.packs === undefined) === (values.to === undefined)) {
  console.error('Usage: node scripts/installer-check.mjs --from <version> (--packs <dir> | --to <version>) [--kit <kit>] [--keep]')
  process.exit(2)
}
const KIT_FLAGS = { live: ['--live'], api: ['--api'], react: ['--inertia=react'], vue: ['--inertia=vue'], svelte: ['--inertia=svelte'], solid: ['--inertia=solid'], angular: ['--inertia=angular'] }
const kitFlags = KIT_FLAGS[values.kit]
if (kitFlags === undefined) {
  console.error(`Unknown kit "${values.kit}": ${Object.keys(KIT_FLAGS).join(', ')}.`)
  process.exit(2)
}
const packs = values.packs === undefined ? undefined : resolve(values.packs)

const work = mkdtempSync(join(tmpdir(), 'oriel-installer-check-'))
const app = join(work, 'app')
let step = ''

/** Runs a command in `cwd`, its output shown; a failure ends the check at the current step. */
function run(command, args, cwd = app) {
  execFileSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } })
}

/** The tarball in `packs` for a package name: @orieljs/framework → orieljs-framework-<version>.tgz. */
function tarball(name) {
  const prefix = `${name.replace(/^@/, '').replace('/', '-')}-`
  const file = readdirSync(packs).find((entry) => entry.startsWith(prefix) && entry.endsWith('.tgz') && /^\d/.test(entry.slice(prefix.length)))
  if (file === undefined) throw new Error(`No tarball for ${name} in ${packs}.`)
  return join(packs, file)
}

try {
  step = `create-oriel-app@${values.from} makes a ${values.kit} app`
  console.log(`\n▸ ${step}`)
  run('npx', ['--yes', `create-oriel-app@${values.from}`, 'app', ...kitFlags, '--pm', 'npm', '--no-install', '--no-git', '--yes'], work)

  const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  const ours = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) => name.startsWith('@orieljs/'))
  if (packs !== undefined) {
    step = `its packages move to the tarballs in ${packs}`
    console.log(`\n▸ ${step}: ${ours.join(', ')}`)
    // The app's packages need others of ours at the new version (@orieljs/vite needs @orieljs/obfuscate), which isn't
    // on npm yet: those come from their tarballs too. npm refuses an override of a direct dependency, so only the rest.
    const overrides = Object.fromEntries(
      readdirSync(packs)
        .filter((file) => /^orieljs-.+-\d+\.\d+\.\d+.*\.tgz$/.test(file))
        .map((file) => `@orieljs/${file.replace(/^orieljs-/, '').replace(/-\d+\.\d+\.\d+.*\.tgz$/, '')}`)
        .filter((name) => !ours.includes(name))
        .map((name) => [name, `file:${tarball(name)}`]),
    )
    writeFileSync(join(app, 'package.json'), `${JSON.stringify({ ...manifest, overrides: { ...manifest.overrides, ...overrides } }, null, 2)}\n`)
    run('npm', ['install', '--save-exact', '--no-audit', '--no-fund', ...ours.map(tarball)])
  } else {
    // An app made by a pinning installer stays on its version until moved: move it as the upgrade guide says.
    step = `its packages move to ${values.to} on npm`
    console.log(`\n▸ ${step}: ${ours.join(', ')}`)
    run('npm', ['install', '--save-exact', '--no-audit', '--no-fund', ...ours.map((name) => `${name}@${values.to}`)])
  }

  step = 'it gets a key and migrates'
  console.log(`\n▸ ${step}`)
  if (!existsSync(join(app, '.env'))) copyFileSync(join(app, '.env.example'), join(app, '.env'))
  run('node', ['oriel', 'key:generate'])
  run('node', ['oriel', 'migrate', '--force'])

  if (manifest.scripts?.build !== undefined) {
    step = 'it builds'
    console.log(`\n▸ ${step}`)
    run('npm', ['run', 'build'])
  }

  step = 'its tests pass'
  console.log(`\n▸ ${step}`)
  run('npm', ['test', '--', '--maxWorkers=2'])

  console.log('\ninstaller check passed')
} catch {
  console.error(`\ninstaller check failed: ${step}`)
  process.exitCode = 1
} finally {
  if (values.keep) console.log(`The app is kept in ${app}.`)
  else rmSync(work, { recursive: true, force: true })
}
