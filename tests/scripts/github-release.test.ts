import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

test('the release helper prints the gh command for the framework version on a dry run', () => {
  const { version } = JSON.parse(readFileSync('src/Oriel/Framework/package.json', 'utf8'))
  const out = execFileSync('node', ['scripts/github-release.mjs', 'notes.md', '--dry-run'], { encoding: 'utf8' }).trim()
  expect(out).toBe(`gh release create "@orieljs/framework@${version}" -R orieljs/framework --prerelease --title "v${version}" --notes-file notes.md`)
})

test('the release helper asks for a notes file', () => {
  expect(() => execFileSync('node', ['scripts/github-release.mjs'], { stdio: 'pipe' })).toThrow()
})
