import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const docs = join(import.meta.dirname, '../../docs')

test('every docs page is in the navigation, and every navigation slug has a page', () => {
  const navigation = JSON.parse(readFileSync(join(docs, 'navigation.json'), 'utf8')) as { sections: Array<{ pages: Array<{ slug: string }> }> }
  const slugs = navigation.sections.flatMap((section) => section.pages.map((page) => page.slug))
  const pages = readdirSync(docs)
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3))

  expect(slugs.filter((slug, index) => slugs.indexOf(slug) !== index), 'slugs listed twice').toEqual([])
  expect([...slugs].sort()).toEqual([...pages].sort())
})
