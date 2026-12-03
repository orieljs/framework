#!/usr/bin/env node
// Where one function's time comes from in a CPU profile (bench/README.md, "Profiling").
//
//   node bench/callers.mjs <file.cpuprofile> <function> [depth]
//
// Prints the function's self time by call path, `depth` frames up (6 by default), as a share of the profile's samples:
// the six heaviest paths.
import { readFileSync } from 'node:fs'

const [file, name, depth = '6'] = process.argv.slice(2)
if (!file || !name) {
  console.error('Usage: node bench/callers.mjs <file.cpuprofile> <function> [depth]')
  process.exit(1)
}
const profile = JSON.parse(readFileSync(file, 'utf8'))
const byId = new Map(profile.nodes.map((node) => [node.id, node]))
const parent = new Map()
for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
const self = new Map()
profile.samples.forEach((sample, i) => self.set(sample, (self.get(sample) ?? 0) + (profile.timeDeltas[i] ?? 0)))
const total = [...self.values()].reduce((sum, us) => sum + us, 0)
const frame = (callFrame) =>
  `${callFrame.functionName || '(anonymous)'}@${callFrame.url
    .replace(/^.*node_modules\//, '')
    .replace(/^.*\/dist\//, 'dist/')
    .replace(/^file:\/\//, '')}:${callFrame.lineNumber + 1}`
const paths = new Map()
for (const [id, us] of self) {
  if (byId.get(id).callFrame.functionName !== name) continue
  const chain = []
  let current = parent.get(id)
  while (current !== undefined && chain.length < Number(depth)) {
    chain.push(frame(byId.get(current).callFrame))
    current = parent.get(current)
  }
  const key = chain.join(' < ')
  paths.set(key, (paths.get(key) ?? 0) + us)
}
if (paths.size === 0) console.log(`No samples in ${name}.`)
for (const [path, us] of [...paths].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`${((us / total) * 100).toFixed(1)}%  ${path}`)
