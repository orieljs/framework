import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildClassMap, markClassNames, replaceClassMarks, rewriteJavaScript, type AstNode } from '@orieljs/obfuscate'
import { parseAst } from 'vite'
import { describe, expect, test } from 'vitest'

const parse = (code: string) => parseAst(code) as unknown as AstNode
const fixture = (path: string) => readFileSync(join(import.meta.dirname, 'fixtures', path), 'utf8')

const NAMES = [
  'card', 'section', 'section-title', 'description', 'field', 'label', 'input', 'flex', 'items-center', 'grid', 'gap-5',
  'gap-2.5', 'seg', 'seg-icons', 'link', 'btn', 'w-full', 'preview', 'preview-swatch', 'preview-light', 'previews',
  'form', 'hidden', 'contents', 'checkbox', 'text-sm', 'text-body', 'ml-auto', 'md:flex', '[&>svg]:size-4', 'dark',
  'is-active', 'active', 'error', 'block', 'step', 'progress', 'copy-label', 'menu',
]
const map = buildClassMap(NAMES, [])
const short = (name: string) => map[name]!

/** Rewrites a fixture: its marks replaced, and no mark left. */
function rewrite(code: string) {
  const result = rewriteJavaScript(code, map, parse, 'resources/js/Page.js')
  expect(result.code).not.toMatch(/@[a-z0-9]{8}\{/)
  return result
}

describe('the starter kits, as their frameworks compile them', () => {
  test("React: className values, a ternary's branches, and a template's whole names", () => {
    expect(rewrite(fixture('react/Login.tsx.js')).code).toContain(`className: "${short('grid')} ${short('gap-5')}"`)
    expect(rewrite(fixture('react/AppearanceSwitch.tsx.js')).code).toContain(`className: icons ? "${short('seg')} ${short('seg-icons')}" : "${short('seg')}"`)
    expect(rewrite(fixture('react/TextLink.tsx.js')).code).toContain(`className: className ? \`${short('link')} \${className}\` : "${short('link')}"`)
  })

  test('Vue: hoisted class props and normalizeClass arguments', () => {
    const login = rewrite(fixture('vue/Login.vue.js')).code
    expect(login).toContain(`const _hoisted_1 = { class: "${short('field')}" }`)
    expect(login).toContain(`{ class: "${short('flex')} ${short('items-center')} ${short('gap-2.5')}" }`)
    expect(rewrite(fixture('vue/AppearanceSwitch.vue.js')).code).toContain(
      `class: _normalizeClass(__props.icons ? "${short('seg')} ${short('seg-icons')}" : "${short('seg')}")`,
    )
  })

  test("Svelte: the compiled template's class attributes, and set_class values", () => {
    expect(rewrite(fixture('svelte/Login.svelte.js')).code).toContain(`<form class="${short('grid')} ${short('gap-5')}"><div class="${short('field')}">`)
    expect(rewrite(fixture('svelte/AppearanceSwitch.svelte.js')).code).toContain(
      `$.set_class(div, 1, $.clsx(icons() ? '${short('seg')} ${short('seg-icons')}' : '${short('seg')}'))`,
    )
  })

  test("Solid: unquoted class attributes in templates, and className() values through Solid's variables", () => {
    expect(rewrite(fixture('solid/Login.tsx.js')).code).toContain(`<form class="${short('grid')} ${short('gap-5')}"><div class=${short('field')}><label class=${short('label')}`)
    expect(rewrite(fixture('solid/AppearanceSwitch.tsx.js')).code).toContain(`"${short('seg')} ${short('seg-icons')}" : "${short('seg')}"`)
  })

  test("Angular: classes after the 1 marker in consts and hostAttrs, and classProp's name; inputs aren't classes", () => {
    const switcher = rewrite(fixture('angular/AppearanceSwitch.component.ts.js')).code
    expect(switcher).toContain(`["role", "group", 1, "${short('seg')}"]`)
    expect(switcher).toContain(`i0.ɵɵclassProp("${short('seg-icons')}", ctx.icons())`)
    const login = rewrite(fixture('angular/Login.component.ts.js')).code
    expect(login).toContain(`hostAttrs: [1, "${short('contents')}"]`)
    expect(login).toContain('inputs: { status: [1, "status"]')
  })

  test("Live's scripts: classList calls, with dark kept, and the selectors the dashboard's checklist uses", () => {
    expect(rewrite(fixture('live/appearance.ts.js')).code).toContain('classList.toggle("dark"')
    const app = rewrite(fixture('live/app.ts.js')).code
    expect(app).toContain(`closest(".${short('step')}")`)
    expect(app).toContain(`querySelectorAll(".${short('step')}[data-done]")`)
    expect(app).toContain(`querySelector(".${short('copy-label')}")`)
    expect(app).toContain('querySelector("#step-tests")')
  })

  test('a name built from pieces keeps its pieces and is listed, with the file and line', () => {
    for (const path of ['react/Appearance.tsx.js', 'vue/Appearance.vue.js', 'svelte/Appearance.svelte.js', 'solid/Appearance.tsx.js', 'angular/Appearance.component.ts.js']) {
      const { code, warnings } = rewrite(fixture(path))
      expect(code, path).toContain('preview-')
      expect(warnings.length, path).toBeGreaterThan(0)
      expect(warnings[0], path).toMatch(/^resources\/js\/Page\.js:\d+: /)
      expect(warnings[0], path).toContain('preview-')
    }
    // The whole names beside the pieces are still renamed.
    expect(rewrite(fixture('react/Appearance.tsx.js')).code).toContain(`\`${short('preview-swatch')} preview-\${`)
  })
})

describe('class positions', () => {
  const code = (source: string) => rewrite(source).code

  test('only class positions change: the same words elsewhere stay', () => {
    expect(code('const a = { type: "hidden", className: "hidden" }')).toBe(`const a = { type: "hidden", className: "${short('hidden')}" }`)
    expect(code('el.style.display = "flex"; el.setAttribute("aria-hidden", "true")')).toBe('el.style.display = "flex"; el.setAttribute("aria-hidden", "true")')
    expect(code('if (x === "flex") throw new Error("block")')).toBe('if (x === "flex") throw new Error("block")')
  })

  test('classList calls rename their names; toggle keeps its force argument', () => {
    expect(code('el.classList.add("flex", "hidden"); el.classList.toggle("is-active", on); el.classList.contains("error")')).toBe(
      `el.classList.add("${short('flex')}", "${short('hidden')}"); el.classList.toggle("${short('is-active')}", on); el.classList.contains("${short('error')}")`,
    )
    expect(code('el.classList.replace("flex", "grid")')).toBe(`el.classList.replace("${short('flex')}", "${short('grid')}")`)
  })

  test('clsx, cn and classNames: strings, conditionals, arrays and object keys', () => {
    const source = `import { clsx } from 'clsx'\nimport classNames from 'classnames'\nimport { cn } from '@/lib/utils'\nclsx("flex", on && "hidden", [cond ? "grid" : "block"], { "is-active": a, active: b })\nclassNames("btn")\ncn("btn", "w-full")`
    expect(code(source)).toContain(`clsx("${short('flex')}", on && "${short('hidden')}", [cond ? "${short('grid')}" : "${short('block')}"]`)
    expect(code(source)).toContain(`{ "${short('is-active')}": a, "${short('active')}": b }`)
    expect(code(source)).toContain(`classNames("${short('btn')}")`)
    expect(code(source)).toContain(`cn("${short('btn')}", "${short('w-full')}")`)
  })

  test("Solid's classList and Svelte's class directives use their keys", () => {
    expect(code(`import { classList as _$classList } from "solid-js/web"\n_$classList(el, { active: on, "md:flex": wide })`)).toContain(
      `{ "${short('active')}": on, "${short('md:flex')}": wide }`,
    )
    expect(code(`import * as $ from 'svelte/internal/client'\n$.set_class(div, 1, "flex", null, {}, { active: on })`)).toContain(
      `$.set_class(div, 1, "${short('flex')}", null, {}, { "${short('active')}": on })`,
    )
    expect(code(`$.toggle_class(div, "active", on)`)).toBe(`$.toggle_class(div, "${short('active')}", on)`)
  })

  test('selectors in querySelector, querySelectorAll, closest and matches; getElementsByClassName', () => {
    expect(code('document.querySelector(".step.is-active > .card"); el.closest(".menu"); el.matches(":not(.btn)")')).toBe(
      `document.querySelector(".${short('step')}.${short('is-active')} > .${short('card')}"); el.closest(".${short('menu')}"); el.matches(":not(.${short('btn')})")`,
    )
    expect(code(`el.querySelectorAll("#a.flex [data-x='.hidden'], .md\\\\:flex")`)).toBe(`el.querySelectorAll("#a.${short('flex')} [data-x='.hidden'], .${short('md:flex')}")`)
    expect(code('document.getElementsByClassName("flex hidden")')).toBe(`document.getElementsByClassName("${short('flex')} ${short('hidden')}")`)
    expect(code('el.querySelector(".js-hook")')).toBe('el.querySelector(".js-hook")')
  })

  test("a string keeps the code's quotes", () => {
    expect(code("x = { className: 'flex hidden' }")).toBe(`x = { className: '${short('flex')} ${short('hidden')}' }`)
    expect(code(`t('<b class="flex">it\\'s</b>')`)).toBe(`t('<b class="${short('flex')}">it\\'s</b>')`)
  })

  test('properties named for classes: swatchClass, activeClassName, iconClasses, "active-class"', () => {
    expect(code('const previews = [{ value: "light", swatchClass: "preview-swatch preview-light" }]')).toBe(
      `const previews = [{ value: "light", swatchClass: "${short('preview-swatch')} ${short('preview-light')}" }]`,
    )
    expect(code('x = { activeClassName: "is-active", iconClasses: "flex hidden", "active-class": "active" }')).toBe(
      `x = { activeClassName: "${short('is-active')}", iconClasses: "${short('flex')} ${short('hidden')}", "active-class": "${short('active')}" }`,
    )
    expect(code('x = { classification: "flex", subclass: "grid" }')).toBe('x = { classification: "flex", subclass: "grid" }')
  })

  test('a shorthand key keeps its value', () => {
    expect(code('cn({ active })')).toBe(`cn({ "${short('active')}": active })`)
  })

  test('concatenation: whole names renamed, a piece at an edge kept and listed', () => {
    const { code: out, warnings } = rewrite('el.className = "flex btn-" + variant')
    expect(out).toBe(`el.className = "${short('flex')} btn-" + variant`)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('"flex btn-" + variant')
  })

  test("Tailwind's names with brackets and colons, in strings and HTML", () => {
    expect(code('x = { className: "md:flex [&>svg]:size-4" }')).toBe(`x = { className: "${short('md:flex')} ${short('[&>svg]:size-4')}" }`)
    expect(code('t(`<i class="[&amp;&gt;svg]:size-4 flex"></i>`)')).toBe(`t(\`<i class="${short('[&>svg]:size-4')} ${short('flex')}"></i>\`)`)
  })

  test('names the CSS never uses come back as they were', () => {
    expect(code('x = { className: "js-hook flex" }')).toBe(`x = { className: "js-hook ${short('flex')}" }`)
  })

  test("a module that mentions no class isn't parsed", () => {
    let parsed = 0
    const counting = (source: string) => {
      parsed++
      return parse(source)
    }
    expect(markClassNames('export const answer = 42', counting, { file: 'a.js', nonce: 'abcdefgh' }).edits).toEqual([])
    expect(parsed).toBe(0)
  })
})

describe('marks', () => {
  test('a mark wraps each name until the map is known, and replacing restores the unknown ones as written', () => {
    const marked = markClassNames('x = { className: "flex js-hook" }', parse, { file: 'a.js', nonce: 'abcdefgh' })
    const code = marked.edits.reduceRight((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), 'x = { className: "flex js-hook" }')
    expect(code).toContain('@abcdefgh{flex}abcdefgh@')
    expect(replaceClassMarks(code, map, 'abcdefgh')).toBe(`x = { className: "${short('flex')} js-hook" }`)
  })

  test("a minifier's quotes and escapes don't hide a name", () => {
    expect(replaceClassMarks("x={className:'@abcdefgh{[content:\\'x\\']}abcdefgh@'}", { "[content:'x']": 'q' }, 'abcdefgh')).toBe("x={className:'q'}")
  })
})
