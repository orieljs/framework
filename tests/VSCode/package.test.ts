import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const dir = join(import.meta.dirname, '../../src/Oriel/VSCode')
const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

test('the manifest names the extension, its publisher, version and editors, and stays off npm', () => {
  expect(manifest).toMatchObject({
    name: 'orieljs',
    displayName: 'OrielJS',
    publisher: 'orieljs',
    private: true,
    version: '1.0.0',
    engines: { vscode: '^1.90.0' },
    license: 'Apache-2.0',
    homepage: 'https://orieljs.vercel.app/docs',
  })
  // The framework's repository is private: the store pages link nothing in it. The Marketplace refuses a mailto:
  // Issues link (vsce makes one from bugs.email), so the README's Feedback section has the email instead.
  expect(manifest.repository).toBeUndefined()
  expect(manifest.bugs).toBeUndefined()
})

test('it starts in a folder with an oriel file, or one or two folders down (orieljs.appPath), from one bundled CommonJS file', () => {
  expect(manifest.main).toBe('./dist/extension.cjs')
  expect(manifest.activationEvents).toEqual(['workspaceContains:oriel', 'workspaceContains:*/oriel', 'workspaceContains:*/*/oriel'])
})

test('it packages a release, not a pre-release (1.0.0 is the first release in both stores)', () => {
  expect(manifest.scripts.package).toContain('vsce package')
  expect(manifest.scripts.package).not.toContain('--pre-release')
})

test('in a restricted workspace it offers only what runs no code from the app', () => {
  expect(manifest.capabilities.untrustedWorkspaces.supported).toBe('limited')
  expect(manifest.capabilities.untrustedWorkspaces.description).toMatch(/\S/)
})

test('it ships the bundle, its icon, and the license, notice and trademark policy the build copies in', () => {
  expect(existsSync(join(dir, manifest.icon))).toBe(true)
  expect(manifest.scripts.build).toContain('copy-license')
  // .vscodeignore leaves out everything, then lets back in what the .vsix carries.
  const lines = readFileSync(join(dir, '.vscodeignore'), 'utf8').trim().split('\n')
  expect(lines[0]).toBe('**')
  const shipped = lines.slice(1).map((line) => line.replace(/^!/, ''))
  expect(shipped.sort()).toEqual(['LICENSE', 'NOTICE', 'README.md', 'TRADEMARKS.md', 'dist/extension.cjs', manifest.icon, 'package.json', 'snippets/orieljs.code-snippets'].sort())
})

test('the palette commands, as "OrielJS: …"; the ones that run the app need a trusted workspace', () => {
  const commands = Object.fromEntries(manifest.contributes.commands.map((command: { command: string }) => [command.command, command]))
  const titles = Object.fromEntries(Object.entries(commands).map(([id, command]) => [id, `${(command as { category: string }).category}: ${(command as { title: string }).title}`]))
  expect(titles).toEqual({
    'orieljs.make': 'OrielJS: Make…',
    'orieljs.run': 'OrielJS: Run command…',
    'orieljs.migrate': 'OrielJS: Migrate',
    'orieljs.migrateFresh': 'OrielJS: Migrate fresh (with seeders)',
    'orieljs.serve': 'OrielJS: Serve with watch',
    'orieljs.test': 'OrielJS: Run tests',
    'orieljs.routeList': 'OrielJS: Route list',
    'orieljs.openDocs': 'OrielJS: Open docs',
    'orieljs.refresh': 'OrielJS: Read the app again',
  })
  for (const [id, command] of Object.entries(commands)) {
    expect((command as { enablement?: string }).enablement, id).toBe(id === 'orieljs.openDocs' ? undefined : 'isWorkspaceTrusted')
  }
})

test('the settings, with their defaults', () => {
  const properties = manifest.contributes.configuration.properties
  expect(Object.fromEntries(Object.entries(properties).map(([name, setting]) => [name, (setting as { default: unknown }).default]))).toEqual({
    'orieljs.runtime': 'auto',
    'orieljs.types.autoGenerate': true,
    'orieljs.diagnostics.enabled': true,
    'orieljs.appPath': '',
  })
  expect(properties['orieljs.runtime'].enum).toEqual(['auto', 'node', 'bun'])
})

test('the snippets, in .ts and .tsx files', () => {
  expect(manifest.contributes.snippets).toEqual([
    { language: 'typescript', path: './snippets/orieljs.code-snippets' },
    { language: 'typescriptreact', path: './snippets/orieljs.code-snippets' },
  ])
})
