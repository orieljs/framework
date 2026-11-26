import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const css = readFileSync(join(import.meta.dirname, '../../resources/css/app.css'), 'utf8')

/** The custom properties a rule block sets, e.g. block(':root') → ['--page-top', ...]. */
function variables(selector: string): string[] {
  const start = css.indexOf(`  ${selector} {\n`)
  expect(start, `${selector} block`).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('\n  }\n', start))
  return [...body.matchAll(/^\s+(--[\w-]+):/gm)].map((match) => match[1]!).sort()
}

test('dark sets every token light sets, and nothing else', () => {
  const light = variables(':root')
  expect(light.length).toBeGreaterThan(40)
  expect(variables('.dark')).toEqual(light)
})

test("Tailwind's dark: variant follows the class on <html>", () => {
  expect(css).toContain('@custom-variant dark (&:where(.dark, .dark *));')
})

test('the classes the kits use are all defined', () => {
  const classes = [
    'btn', 'btn-secondary', 'btn-quiet', 'btn-danger', 'btn-ghost', 'btn-sm', 'btn-icon', 'card', 'card-danger', 'glass', 'title',
    'section-title', 'description', 'field', 'label', 'input', 'checkbox', 'error', 'status', 'link', 'code', 'seg', 'seg-icons',
    'nav-link', 'avatar', 'brand', 'sky', 'sky-header', 'shell', 'sidebar', 'side-nav', 'side-nav-end', 'shell-main', 'topbar',
    'crumbs', 'page', 'menu', 'menu-button', 'menu-panel', 'menu-panel-start', 'menu-who', 'menu-item', 'progress', 'step',
    'step-title', 'step-text', 'check', 'copy', 'copy-label', 'facts', 'healthy', 'section', 'form', 'previews', 'preview',
    'preview-swatch', 'preview-light', 'preview-dark', 'preview-system', 'qr-code', 'setup-key', 'recovery-codes', 'actions',
  ]
  for (const name of classes) expect(css, `.${name}`).toMatch(new RegExp(`\\.${name}[\\s,:.\\[>{]`))
})

test('system fonts only: no web font is loaded', () => {
  expect(css).not.toMatch(/@font-face|fonts\.googleapis|@import url/)
})
