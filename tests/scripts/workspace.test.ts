import { expect, test } from 'vitest'

const names = ['contracts', 'container', 'collections', 'support', 'config', 'foundation']

// Must hold whether or not dist/ exists: tests always run against TypeScript source (the oriel-source condition).
test.each(names)('@orieljs/%s resolves to its TypeScript source', async (name) => {
  const folder = name[0]!.toUpperCase() + name.slice(1)
  expect(import.meta.resolve(`@orieljs/${name}`)).toMatch(new RegExp(`/src/Oriel/${folder}/index\\.ts$`))
  const viaPackage: unknown = await import(`@orieljs/${name}`)
  const viaSource: unknown = await import(`../../src/Oriel/${folder}/index.ts`)
  expect(viaPackage).toBe(viaSource)
})
