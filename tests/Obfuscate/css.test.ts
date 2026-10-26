import { buildClassMap, classNamesInCss, rewriteCss } from '@orieljs/obfuscate'
import { describe, expect, test } from 'vitest'

/** Tailwind 4's output, as a production build writes it: escaped names, variants, nesting, at-rules. */
const TAILWIND = String.raw`@layer theme,base,components,utilities;
@layer utilities{
.flex{display:flex}
.items-center{align-items:center}
.md\:flex{@media (width>=48rem){display:flex}}
.w-1\/2{width:50%}
.hover\:bg-violet-500:hover{background-color:var(--color-violet-500)}
.\[\&\>svg\]\:size-4>svg{width:calc(var(--spacing)*4);height:calc(var(--spacing)*4)}
.group:hover .group-hover\:x{opacity:1}
.\32xl\:text-lg{font-size:1.125rem}
.lg\:grid-cols-\[1\.6fr_1fr\]{grid-template-columns:1.6fr 1fr}
.btn{&:hover{@media (hover:hover){color:red}}&.is-active{color:blue}}
}
@media (width<=480px){.glass{padding:.5rem;background:url("data:image/svg+xml,%3Csvg class='nope'%3E")}}
.dark{color-scheme:dark}
:where(.dark,.dark *) .card{color:white}
@keyframes spin{from{transform:rotate(0)}12.5%{opacity:.5}to{transform:rotate(360deg)}}
/* .commented-out{color:red} */
#main.flex{order:1}
[data-state=".open"] .menu{display:block}
`

describe('classNamesInCss', () => {
  test("reads every class selector, unescaped, once, sorted, and nothing that isn't one", () => {
    expect(classNamesInCss(TAILWIND)).toEqual(
      [
        '2xl:text-lg',
        '[&>svg]:size-4',
        'btn',
        'card',
        'dark',
        'flex',
        'glass',
        'group',
        'group-hover:x',
        'hover:bg-violet-500',
        'is-active',
        'items-center',
        'lg:grid-cols-[1.6fr_1fr]',
        'md:flex',
        'menu',
        'w-1/2',
      ].sort(),
    )
  })
})

describe('buildClassMap', () => {
  const names = ['flex', 'items-center', 'md:flex', 'dark', 'js-hook', 'w-1/2', 'group']

  test('is stable: the same names give the same map, in any order', () => {
    const shuffled = [...names].reverse()
    expect(buildClassMap(shuffled, ['js-hook'])).toEqual(buildClassMap(names, ['js-hook']))
  })

  test('leaves dark and every kept name out, and hands out short names', () => {
    const map = buildClassMap(names, ['js-hook'])
    expect(Object.keys(map).sort()).toEqual(['flex', 'group', 'items-center', 'md:flex', 'w-1/2'])
    for (const short of Object.values(map)) expect(short).toMatch(/^[a-z][a-z0-9]*$/)
    expect(new Set(Object.values(map)).size).toBe(5)
  })

  test('never hands out a name the CSS already uses, so rewriting twice is rewriting once', () => {
    const map = buildClassMap(['a', 'b', 'flex', 'grid'], [])
    for (const short of Object.values(map)) expect(['a', 'b', 'flex', 'grid']).not.toContain(short)
    const once = rewriteCss('.a{}.b{}.flex{}.grid{}', map)
    expect(rewriteCss(once, map)).toBe(once)
  })

  test("a name's short name doesn't depend on the other names, so a new class moves no other", () => {
    const before = buildClassMap(['flex', 'grid', 'items-center'], [])
    const after = buildClassMap(['flex', 'grid', 'items-center', 'gap-4', 'aaa', 'zzz'], [])
    for (const name of ['flex', 'grid', 'items-center']) expect(after[name]).toBe(before[name])
  })

  test('thousands of names get thousands of short names, four characters (five when two collide)', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `c-${i}`)
    const shorts = Object.values(buildClassMap(many, []))
    expect(new Set(shorts).size).toBe(5000)
    for (const short of shorts) expect(short).toMatch(/^[a-z][a-z0-9]{3,4}$/)
  })

  test("skips names ad blockers hide, such as 'ad' and 'ads'", () => {
    const shorts = Object.values(buildClassMap(Array.from({ length: 5000 }, (_, i) => `c-${i}`), []))
    expect(shorts.filter((short) => short.startsWith('ad'))).toEqual([])
  })
})

describe('rewriteCss', () => {
  const map = buildClassMap(classNamesInCss(TAILWIND), [])

  test('renames class selectors, with plain short names, and keeps dark', () => {
    const css = rewriteCss(TAILWIND, map)
    expect(css).toContain(`.${map['md:flex']}{@media (width>=48rem){display:flex}}`)
    expect(css).toContain(`.${map['[&>svg]:size-4']}>svg{`)
    expect(css).toContain(`.${map.group}:hover .${map['group-hover:x']}{`)
    expect(css).toContain(`.${map.btn}{&:hover{@media (hover:hover){color:red}}&.${map['is-active']}{color:blue}}`)
    expect(css).toContain(':where(.dark,.dark *)')
    expect(css).not.toContain('items-center')
    expect(css).not.toMatch(/\.[a-z0-9]+\\/)
  })

  test('leaves ids, urls, attribute selectors, comments, numbers and at-rules as they are', () => {
    const css = rewriteCss(TAILWIND, map)
    expect(css).toContain(`#main.${map.flex}{order:1}`)
    expect(css).toContain(`[data-state=".open"] .${map.menu}{`)
    expect(css).toContain(`url("data:image/svg+xml,%3Csvg class='nope'%3E")`)
    expect(css).toContain('padding:.5rem')
    expect(css).toContain('12.5%{opacity:.5}')
    expect(css).toContain('/* .commented-out{color:red} */')
    expect(css).toContain('@layer theme,base,components,utilities;')
  })
})
