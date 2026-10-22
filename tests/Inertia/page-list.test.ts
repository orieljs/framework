import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageNames } from '@orieljs/inertia'
import { afterEach, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const EXTENSIONS = ['js', 'jsx', 'svelte', 'ts', 'tsx', 'vue', 'component.ts']

test('the pages under the page paths, named as inertia() takes them', () => {
  const root = mkdtempSync(join(tmpdir(), 'oriel-pages-'))
  dirs.push(root)
  const pages = join(root, 'resources/js/pages')
  mkdirSync(join(pages, 'Posts'), { recursive: true })
  writeFileSync(join(pages, 'Posts/Show.tsx'), '')
  writeFileSync(join(pages, 'Welcome.vue'), '')
  writeFileSync(join(pages, 'Dashboard.component.ts'), '')
  writeFileSync(join(pages, 'notes.md'), '')
  expect(pageNames([pages], EXTENSIONS)).toEqual([
    { name: 'Dashboard', file: join(pages, 'Dashboard.component.ts') },
    { name: 'Posts/Show', file: join(pages, 'Posts/Show.tsx') },
    { name: 'Welcome', file: join(pages, 'Welcome.vue') },
  ])
})

test('a missing page path gives no pages', () => {
  expect(pageNames([join(tmpdir(), 'oriel-no-such-folder')], EXTENSIONS)).toEqual([])
})
