import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const templates = 'src/Oriel/CreateApp/templates'
const DOCS = 'https://orieljs.vercel.app/docs'

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? (entry.name === 'node_modules' ? [] : files(join(dir, entry.name))) : [join(dir, entry.name)],
  )
}

test('the documentation links in the starter kits go to the docs site', () => {
  const all = files(templates)
  expect(all.filter((file) => readFileSync(file, 'utf8').includes('github.com/orieljs/framework#readme'))).toEqual([])
  const linking = all.filter((file) => readFileSync(file, 'utf8').includes(DOCS)).map((file) => file.slice(templates.length + 1)).sort()
  expect(linking).toEqual([
    'angular/resources/js/components/SidebarNav.component.ts',
    'angular/resources/js/pages/Dashboard.component.ts',
    'base/resources/views/welcome.tsx',
    'live/resources/views/components/sidebar-nav.tsx',
    'live/resources/views/dashboard.tsx',
    'react/resources/js/components/SidebarNav.tsx',
    'react/resources/js/pages/Dashboard.tsx',
    'solid/resources/js/components/SidebarNav.tsx',
    'solid/resources/js/pages/Dashboard.tsx',
    'svelte/resources/js/components/SidebarNav.svelte',
    'svelte/resources/js/pages/Dashboard.svelte',
    'vue/resources/js/components/SidebarNav.vue',
    'vue/resources/js/pages/Dashboard.vue',
  ])
})

test("while the framework's repository is private, the starter kits link npm's package page instead", () => {
  const all = files(templates)
  expect(all.filter((file) => readFileSync(file, 'utf8').includes('github.com/orieljs/framework')).map((file) => file.slice(templates.length + 1))).toEqual([])
  const welcome = readFileSync(join(templates, 'base/resources/views/welcome.tsx'), 'utf8')
  expect(welcome).toContain('href="https://www.npmjs.com/package/@orieljs/framework?activeTab=versions">Release notes</a>')
})
