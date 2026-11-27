import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

/** A workflow's `on:` block, as written: the line itself and the indented lines under it. */
function triggers(workflow: string): string {
  const lines = readFileSync(join(import.meta.dirname, '../../.github/workflows', workflow), 'utf8').split('\n')
  const start = lines.findIndex((line) => line.startsWith('on:'))
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line))
  return lines.slice(start, end).join('\n').trim()
}

test('CI runs on pushes to main and on pull requests: a release tag starts no second run', () => {
  expect(triggers('ci.yml')).toBe('on:\n  push:\n    branches: [main]\n  pull_request: {}')
})

test('the starter kits run on release tags and by hand, not on every push', () => {
  expect(triggers('kits.yml')).toBe("on:\n  push:\n    tags: ['@orieljs/framework@*']\n  workflow_dispatch: {}")
})

test("the kits' pack job builds two packages at a time, as CI does: all the type builds at once outgrow the runner", () => {
  const workflows = join(import.meta.dirname, '../../.github/workflows')
  const kits = readFileSync(join(workflows, 'kits.yml'), 'utf8')
  expect(kits).toContain('      - run: pnpm build --concurrency=2\n      - run: node scripts/pack-local.mjs --no-build --out=packs\n')
  expect(readFileSync(join(workflows, 'ci.yml'), 'utf8')).toContain('pnpm build --concurrency=2')
})
