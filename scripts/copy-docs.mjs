#!/usr/bin/env node
// Copies the docs' pages and navigation into the current package (src/Oriel/Framework), so the published package
// carries the docs of its own version (the site can read them from npm). The docs app's fixtures stay behind.
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const target = join(process.cwd(), 'docs')
rmSync(target, { recursive: true, force: true })
cpSync(join(root, 'docs'), target, { recursive: true, filter: (source) => !source.includes(`${join(root, 'docs', 'fixtures')}`) })
