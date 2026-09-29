#!/usr/bin/env node
// Creates the GitHub release for the current framework version. Usage: node scripts/github-release.mjs <notes-file> [--dry-run]
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const [notes, flag] = process.argv.slice(2)
if (!notes) { console.error('Usage: node scripts/github-release.mjs <notes-file> [--dry-run]'); process.exit(1) }
const { version } = JSON.parse(readFileSync('src/Oriel/Framework/package.json', 'utf8'))
const args = ['release', 'create', `@orieljs/framework@${version}`, '-R', 'orieljs/framework', '--title', `v${version}`, '--notes-file', notes]
if (version.includes('-')) args.splice(5, 0, '--prerelease')
if (flag === '--dry-run') console.log(['gh', ...args.map((a) => (a.includes('@') || a.startsWith('v') ? `"${a}"` : a))].join(' '))
else execFileSync('gh', args, { stdio: 'inherit' })
