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

describe("rewriteHtml: Alpine's class bindings", () => {
  const alpine = { ...map, block: 'g', active: 'h', 'text-red-500': 'i', 'opacity-0': 'j', 'transition-opacity': 'k' }

  test('renames classes in :class and x-bind:class', () => {
    expect(rewriteHtml(`<div class="hidden" :class="open ? 'block' : 'hidden'">`, alpine)).toBe(`<div class="c" :class="open ? 'g' : 'c'">`)
    expect(rewriteHtml(`<a x-bind:class="{ 'active text-red-500': on, hidden: !on, unknown: on }">`, alpine)).toBe(
      `<a x-bind:class="{ 'h i': on, c: !on, unknown: on }">`,
    )
  })

  test('reads and writes the entities a rendered view puts in the attribute', () => {
    expect(rewriteHtml('<div :class="open ? &#039;block&#039; : &#039;hidden&#039;">', alpine)).toBe(
      '<div :class="open ? &#039;g&#039; : &#039;c&#039;">',
    )
  })

  test('renames the class lists in x-transition attributes', () => {
    const html = '<div x-transition:enter="transition-opacity" x-transition:enter-start="opacity-0" x-transition:leave-end="opacity-0 x">'
    expect(rewriteHtml(html, alpine)).toBe('<div x-transition:enter="k" x-transition:enter-start="j" x-transition:leave-end="j x">')
  })

  test('leaves other Alpine attributes alone', () => {
    const html = `<div x-data="{ type: 'hidden', open: false }" x-show="open" @click="open = !open">`
    expect(rewriteHtml(html, alpine)).toBe(html)
  })

  test('a template literal in :class: whole words and the strings inside ${} are renamed, a piece glued to ${} is not', () => {
    expect(rewriteHtml('<div :class="`btn-${size} hidden`">', alpine)).toBe('<div :class="`btn-${size} c`">')
    expect(rewriteHtml(`<div :class="\`flex \${open ? 'block' : ''} x\`">`, alpine)).toBe(`<div :class="\`a \${open ? 'g' : ''} x\`">`)
    expect(rewriteHtml(`<div :class="\`\${on ? 'active' : 'hidden'}\`">`, alpine)).toBe(`<div :class="\`\${on ? 'h' : 'c'}\`">`)
  })

  test('a call in :class is left as it is', () => {
    const html = '<div x-bind:class="classesFor(item)">'
    expect(rewriteHtml(html, alpine)).toBe(html)
  })

  test('a string compared in the expression is not a class', () => {
    expect(rewriteHtml(`<div :class="tab === 'hidden' ? 'block' : 'hidden'">`, alpine)).toBe(`<div :class="tab === 'hidden' ? 'g' : 'c'">`)
    expect(rewriteHtml(`<div :class="{ block: 'hidden' !== tab }">`, alpine)).toBe(`<div :class="{ g: 'hidden' !== tab }">`)
  })
})
