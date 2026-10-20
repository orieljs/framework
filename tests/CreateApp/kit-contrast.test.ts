import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

// WCAG 2 AA for the starter kits' text: 4.5:1 for normal-size text, computed from the colours in the templates.

const templates = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates')
const css = readFileSync(join(templates, 'web/resources/css/app.css'), 'utf8')
const welcome = readFileSync(join(templates, 'base/resources/views/welcome.tsx'), 'utf8')

type Rgb = [number, number, number]

/** `#rgb` or `#rrggbb` as 0–255 channels. */
function rgb(hex: string): Rgb {
  const digits = hex.slice(1)
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16)) as Rgb
}

/** WCAG 2's relative luminance. */
function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2's contrast ratio of two colours. */
function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

/** The colour `t` of the way from `from` to `to` (a gradient's stops are mixed in sRGB). */
const mix = (from: Rgb, to: Rgb, t: number): Rgb => from.map((channel, index) => channel + (to[index]! - channel) * t) as Rgb

/** The custom properties one theme block of app.css sets (`:root` is light, `.dark` dark), by name. */
function tokens(selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`  ${selector} {\n`)
  expect(start, `${selector} block`).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('\n  }\n', start))
  return Object.fromEntries([...body.matchAll(/^\s+--([\w-]+):\s*([^;]+);/gm)].map((match) => [match[1]!, match[2]!]))
}

/** The hex colours in a token's value: the colour itself, or a gradient's stops. */
const colors = (value: string): Rgb[] => [...value.matchAll(/#[0-9a-f]{3,6}\b/gi)].map((match) => rgb(match[0]))

/** One declaration of one rule of app.css, e.g. declaration('.btn-danger', 'background'). */
function declaration(selector: string, property: string): string {
  const start = css.indexOf(`  ${selector} {\n`)
  expect(start, selector).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('\n  }\n', start))
  const value = new RegExp(`^\\s+${property}:\\s*([^;]+);`, 'm').exec(body)?.[1]
  expect(value, `${selector} { ${property} }`).toBeDefined()
  return value!
}

/** The text colours of the theme, and the surfaces the kits put text on (every stop of their gradients). */
const TEXT = ['ink', 'body', 'muted', 'faint', 'accent', 'success', 'danger']
const SURFACES = ['page-top', 'page-bottom', 'surface', 'topbar', 'sidebar', 'well']

describe('the kit stylesheet', () => {
  for (const [theme, selector] of [['light', ':root'], ['dark', '.dark']] as const) {
    test(`every text colour reaches 4.5:1 on every surface, ${theme}`, () => {
      const values = tokens(selector)
      const failures: string[] = []
      for (const text of TEXT) {
        const textColors = colors(values[text]!)
        expect(textColors, `--${text} is one hex colour`).toHaveLength(1)
        const [color] = textColors
        for (const surface of SURFACES) {
          const stops = colors(values[surface]!)
          expect(stops.length, `--${surface} has hex stops`).toBeGreaterThan(0)
          for (const stop of stops) {
            const ratio = contrast(color!, stop)
            if (ratio < 4.5) failures.push(`--${text} on --${surface} ${stop.join(',')}: ${ratio.toFixed(2)}`)
          }
        }
      }
      expect(failures).toEqual([])
    })
  }

  test('white on .btn-danger reaches 4.5:1 everywhere at rest, and behind the label (from 30% down) on hover', () => {
    expect(declaration('.btn-danger', 'color')).toBe('#ffffff')
    const [top, bottom] = colors(declaration('.btn-danger', 'background')) as [Rgb, Rgb]
    const brightness = Number(/brightness\(([\d.]+)\)/.exec(declaration('.btn:hover', 'filter'))![1])
    const white: Rgb = [255, 255, 255]
    for (let step = 0; step <= 100; step++) {
      const color = mix(top, bottom, step / 100)
      expect(contrast(white, color), `at rest, ${step}% down`).toBeGreaterThanOrEqual(4.5)
      // The label's glyphs sit between 31% and 64% of the height, at both .btn and .btn-sm (measured in Chromium).
      const hovered = color.map((channel) => Math.min(255, channel * brightness)) as Rgb
      if (step >= 30) expect(contrast(white, hovered), `on hover, ${step}% down`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

/** A colour of the welcome page's table: `#rgb`, `#rrggbb`, `rgb(r g b / alpha)` or `transparent`, with its alpha. */
function rgba(value: string): { color: Rgb; alpha: number } {
  if (value === 'transparent') return { color: [0, 0, 0], alpha: 0 }
  if (value.startsWith('#')) return { color: rgb(value), alpha: 1 }
  const [r, g, b, alpha = '1'] = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(value)!.slice(1)
  return { color: [Number(r), Number(g), Number(b)], alpha: Number(alpha) }
}

/** `top` laid over the opaque `under`. */
function over(top: string, under: Rgb): Rgb {
  const { color, alpha } = rgba(top)
  return mix(under, color, alpha)
}

/** The welcome page's colours: name → [light, dark], from its `colors` table. */
function welcomeColors(): Record<string, [string, string]> {
  const table = /^const colors[^{]*\{\n([\s\S]*?)\n\}/m.exec(welcome)?.[1]
  expect(table, "the welcome page's colors table").toBeDefined()
  return Object.fromEntries([...table!.matchAll(/^ {2}'?([\w-]+)'?: \['([^']+)', '([^']+)'\],$/gm)].map((match) => [match[1]!, [match[2]!, match[3]!]]))
}

describe('the welcome page', () => {
  for (const [theme, index] of [['light', 0], ['dark', 1]] as const) {
    test(`its text reaches 4.5:1 wherever it sits on the sky, ${theme}`, () => {
      const table = welcomeColors()
      const color = (name: string) => rgba(table[name]![index]).color
      // The sky: the glow is centred a quarter of the way down and gives way to mid by about half the page; edge
      // and base below; the dawn glow (light only) is strongest at the bottom right, under the footer.
      const dawn = over(table.dawn![index], color('edge'))
      const sky = [color('glow'), color('mid'), color('edge'), color('base'), dawn]
      const lower = [color('mid'), color('edge'), color('base'), dawn]
      const panel = sky.map((under) => over(table.panel![index], under))
      const placements: Array<[string[], Rgb[], string]> = [
        [['ink', 'body', 'em'], sky, 'the hero'],
        [['ink', 'muted'], lower, 'the features'],
        [['faint'], [color('edge'), color('base'), dawn], 'the footer'],
        [['body', 'index', 'accent'], panel, 'the steps panel'],
      ]
      const failures: string[] = []
      for (const [names, backgrounds, where] of placements) {
        for (const name of names) {
          for (const background of backgrounds) {
            const ratio = contrast(color(name), background)
            if (ratio < 4.5) failures.push(`--${name} on ${where} ${background.map(Math.round).join(',')}: ${ratio.toFixed(2)}`)
          }
        }
      }
      expect(failures).toEqual([])
    })
  }
})
