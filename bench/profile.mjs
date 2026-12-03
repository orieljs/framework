// node bench/profile.mjs <file.cpuprofile>: where a V8 CPU profile spent its time, by package and by function (the top 25).
import { readFileSync } from 'node:fs'
const profile = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const byId = new Map(profile.nodes.map((n) => [n.id, n]))
const self = new Map()
const dt = profile.timeDeltas
for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + (dt[i] ?? 0))
const total = [...self.values()].reduce((a, b) => a + b, 0)
const fn = new Map(), pkg = new Map()
for (const [id, us] of self) {
  const { callFrame: f } = byId.get(id)
  const key = `${f.functionName || '(anon)'}  ${f.url.replace(/^.*node_modules\//, 'nm/').replace(/^.*\/src\/Oriel\//, 'oriel/').replace(/^file:\/\//, '')}:${f.lineNumber + 1}`
  fn.set(key, (fn.get(key) ?? 0) + us)
  const m = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(f.url)
  const p = f.url === '' ? `(${f.functionName || 'native'})` : m ? m[1] : f.url.startsWith('node:') ? f.url : 'app/other'
  pkg.set(p, (pkg.get(p) ?? 0) + us)
}
const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${((v / total) * 100).toFixed(1).padStart(5)}%  ${k}`).join('\n')
console.log(`total sampled: ${(total / 1e6).toFixed(1)} s\n-- by package --\n${top(pkg, 14)}\n-- by function --\n${top(fn, 25)}`)
