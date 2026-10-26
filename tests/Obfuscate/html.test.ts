import { rewriteClassList, rewriteHtml } from '@orieljs/obfuscate'
import { describe, expect, test } from 'vitest'

const map: Record<string, string> = {
  flex: 'a',
  'md:flex': 'b',
  hidden: 'c',
  'opacity-50': 'd',
  '[&>svg]:size-4': 'e',
  'pointer-events-none': 'f',
}

describe('rewriteClassList', () => {
  test('renames known names, keeps unknown ones and the whitespace', () => {
    expect(rewriteClassList('flex  md:flex x', map)).toBe('a  b x')
    expect(rewriteClassList('\n  flex\thidden ', map)).toBe('\n  a\tc ')
  })
})

describe('rewriteHtml', () => {
  test('renames class attributes, whatever their quotes', () => {
    expect(rewriteHtml('<div class="flex  md:flex x">', map)).toBe('<div class="a  b x">')
    expect(rewriteHtml("<span class='hidden'>", map)).toBe("<span class='c'>")
    expect(rewriteHtml('<p class=flex>', map)).toBe('<p class=a>')
    expect(rewriteHtml('<svg CLASS="flex"><path class="hidden"/></svg>', map)).toBe('<svg CLASS="a"><path class="c"/></svg>')
  })

  test('only class positions change: other attributes and text keep the same words', () => {
    expect(rewriteHtml('<input type="hidden" class="flex">', map)).toBe('<input type="hidden" class="a">')
    expect(rewriteHtml('<div aria-hidden="true" data-class="flex">flex hidden</div>', map)).toBe('<div aria-hidden="true" data-class="flex">flex hidden</div>')
  })

  test("renames Live's class attributes", () => {
    expect(rewriteHtml('<button o:loading-class="opacity-50">', map)).toBe('<button o:loading-class="d">')
    expect(rewriteHtml('<form o:loading-class-remove="flex" o:offline-class.delay="pointer-events-none">', map)).toBe(
      '<form o:loading-class-remove="a" o:offline-class.delay="f">',
    )
    expect(rewriteHtml('<button o:click="flex">', map)).toBe('<button o:click="flex">')
  })

  test('reads escaped characters in a class value', () => {
    expect(rewriteHtml('<i class="[&amp;&gt;svg]:size-4 flex">', map)).toBe('<i class="e a">')
    expect(rewriteHtml('<i class="[&>svg]:size-4">', map)).toBe('<i class="e">')
  })

  test('leaves scripts, styles, comments and text areas alone', () => {
    const html = [
      '<script>const el = "<div class=\'flex\'>"; if (a<b) el.className = "hidden"</script>',
      '<style>.flex{display:flex}</style>',
      '<!-- <div class="flex"> -->',
      '<textarea><b class="flex"></b></textarea>',
      '<b class="flex">x</b>',
    ].join('')
    expect(rewriteHtml(html, map)).toBe(html.replace('<b class="flex">x</b>', '<b class="a">x</b>'))
  })

  test('a page with no map entries comes back as it was', () => {
    const page = '<!doctype html><html><body class="other"><a href="/flex">flex</a></body></html>'
    expect(rewriteHtml(page, map)).toBe(page)
    expect(rewriteHtml(page, {})).toBe(page)
  })
})
