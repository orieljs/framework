#!/usr/bin/env node
// Copies the repository's LICENSE, NOTICE and TRADEMARKS.md into the current package, so npm ships them with dist.
import { copyFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
for (const file of ['LICENSE', 'NOTICE', 'TRADEMARKS.md']) copyFileSync(join(root, file), join(process.cwd(), file))
