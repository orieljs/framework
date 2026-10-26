import { describe, expect, test } from 'vitest'
import { exportFileName, sameSiteLinks } from '../../src/Oriel/Http/export/paths'

describe('exportFileName', () => {
  test('a page is written as <path>.html, the home page as index.html', () => {
    expect(exportFileName('/', 'html')).toBe('index.html')
    expect(exportFileName('/docs/routing', 'html')).toBe('docs/routing.html')
    expect(exportFileName('/docs/routing/', 'html')).toBe('docs/routing.html')
  })

  test('or as <path>/index.html', () => {
    expect(exportFileName('/', 'directory')).toBe('index.html')
    expect(exportFileName('/docs/routing', 'directory')).toBe('docs/routing/index.html')
    expect(exportFileName('/docs/', 'directory')).toBe('docs/index.html')
  })

  test('a path with an extension keeps it, and an encoded path is decoded', () => {
    expect(exportFileName('/feed.xml', 'html')).toBe('feed.xml')
    expect(exportFileName('/feed.xml', 'directory')).toBe('feed.xml')
    expect(exportFileName('/a%20b', 'html')).toBe('a b.html')
  })
})

describe('sameSiteLinks', () => {
  const page = 'https://app.test/docs/'
  const base = 'https://app.test'

  test("the page's links to the same site, as paths without query or hash, each once, in order", () => {
    const html = `
      <a href="/docs">Docs</a>
      <a class="x" href='routing'>Routing</a>
      <a href=https://app.test/x?y=1#z>X</a>
      <a href="https://other.test/">Other</a>
      <a href="mailto:hello@app.test">Mail</a> <a href="tel:+1">Call</a> <a href="javascript:void(0)">JS</a>
      <a href="#top">Top</a>
      <a href="/docs">Docs again</a>
      <a href="/about/">About</a>
      <link href="/style.css" rel="stylesheet">
      <a name="anchor-without-href">A</a>`
    expect(sameSiteLinks(html, page, base)).toEqual(['/docs', '/docs/routing', '/x', '/about'])
  })

  test('decodes the paths', () => {
    expect(sameSiteLinks('<a href="/a%20b">A</a>', page, base)).toEqual(['/a b'])
  })
})
