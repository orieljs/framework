#!/usr/bin/env node
// Writes @orieljs/framework's version into Application.version. Runs after `changeset version`.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.env.ORIEL_ROOT ?? process.cwd()
const { version } = JSON.parse(await readFile(join(root, 'src/Oriel/Framework/package.json'), 'utf8'))
const file = join(root, 'src/Oriel/Foundation/Application.ts')
const source = await readFile(file, 'utf8')
const pattern = /readonly version = '[^']*'/
if (!pattern.test(source)) {
  console.error(`No "readonly version = '…'" in ${file}`)
  process.exit(1)
}
const updated = source.replace(pattern, `readonly version = '${version}'`)
if (updated !== source) await writeFile(file, updated)
console.log(`Application.version = ${version}`)
