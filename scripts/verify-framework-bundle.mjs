#!/usr/bin/env node
// Checks that a built @orieljs/framework is self-contained: its dist may import only node builtins,
// its own chunks, and packages declared in its "dependencies". No other @orieljs/* package may leak in.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join } from 'node:path'
import { init, parse } from 'es-module-lexer'
import ts from 'typescript'

const packageDir = process.argv[2] ?? 'src/Oriel/Framework'
const dist = join(packageDir, 'dist')
if (!existsSync(dist)) {
  console.error(`${dist} does not exist. Run pnpm build first.`)
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
const allowed = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})])
const builtins = new Set(builtinModules)

const packageOf = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')

const problems = []
await init

// Every published export target (types and code) must have been built.
const exportsMap = pkg.publishConfig?.exports ?? pkg.exports ?? {}
for (const [subpath, conditions] of Object.entries(exportsMap)) {
  for (const [condition, target] of Object.entries(conditions)) {
    if (!existsSync(join(packageDir, target))) problems.push(`exports["${subpath}"].${condition} -> ${target} is missing`)
  }
}

/** A relative specifier must point at a file inside dist ('./x' may mean x.d.ts / x.js). */
function resolvesInDist(fromFile, specifier) {
  const base = join(dist, dirname(fromFile), specifier)
  const candidates = fromFile.endsWith('.d.ts')
    ? [base, `${base}.d.ts`, base.replace(/\.js$/, '.d.ts'), join(base, 'index.d.ts')]
    : [base, `${base}.js`, join(base, 'index.js')]
  return candidates.some((candidate) => existsSync(candidate))
}

/** Module specifiers of a built file. JS goes through a lexer, so import-like text in strings or templates is ignored. */
function specifiersOf(file) {
  const source = readFileSync(join(dist, file), 'utf8')
  if (file.endsWith('.d.ts')) return ts.preProcessFile(source, true, false).importedFiles.map((entry) => entry.fileName)
  const [imports] = parse(source)
  return imports.flatMap((entry) => (entry.n === undefined ? [] : [entry.n]))
}

for (const file of readdirSync(dist, { recursive: true, encoding: 'utf8' })) {
  if (!/\.(m?js|d\.ts)$/.test(file)) continue
  for (const specifier of specifiersOf(file)) {
    if (specifier.startsWith('.')) {
      if (!resolvesInDist(file, specifier)) problems.push(`${file}: imports ${specifier}, which is not in dist`)
      continue
    }
    if (specifier.startsWith('node:') || builtins.has(specifier)) continue
    const name = packageOf(specifier)
    if (name.startsWith('@orieljs/')) problems.push(`${file}: imports ${specifier} (must be bundled)`)
    else if (!allowed.has(name)) problems.push(`${file}: imports ${specifier}, which is not in dependencies`)
  }
}

if (problems.length > 0) {
  console.error(`${pkg.name} is not self-contained:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`${pkg.name} dist is self-contained.`)
