import { e, Fragment, HtmlString, isElement, raw, renderToString, ViewRenderError, type Renderable } from '@orieljs/view'
import { describe, expect, test } from 'vitest'

const html = (node: Renderable) => renderToString(node)

describe('elements', () => {
  test('jsx() only describes an element; nothing renders until renderToString()', () => {
    const element = <p class="x">hi</p>
    expect(isElement(element)).toBe(true)
    expect(element.type).toBe('p')
    expect(element.props).toEqual({ class: 'x', children: 'hi' })
  })

  test('nested elements, text and numbers', async () => {
    expect(await html(<ul><li>One</li><li>{2}</li><li>{3n}</li></ul>)).toBe('<ul><li>One</li><li>2</li><li>3</li></ul>')
  })

  test('null, undefined and booleans render nothing (conditional rendering)', async () => {
    const show = false
    expect(await html(<div>{null}{undefined}{true}{show && <b>no</b>}</div>)).toBe('<div></div>')
  })

  test('arrays and other iterables render in order', async () => {
    const items = ['a', 'b']
    expect(await html(<ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>)).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(await html(<p>{new Set(['x', 'y'])}</p>)).toBe('<p>xy</p>')
  })

  test('fragments render only their children', async () => {
    expect(await html(<><i>a</i><i>b</i></>)).toBe('<i>a</i><i>b</i>')
    expect(await html(<Fragment>c</Fragment>)).toBe('c')
  })

  test('void elements have no closing tag and reject children', async () => {
    expect(await html(<div><br /><img src="/a.png" alt="" /><input name="q" /></div>)).toBe(
      '<div><br><img src="/a.png" alt=""><input name="q"></div>',
    )
    await expect(html(<br>x</br>)).rejects.toThrow('<br> is a void element')
  })

  test('<html> gets the doctype', async () => {
    expect(await html(<html lang="en"><body /></html>)).toBe('<!DOCTYPE html><html lang="en"><body></body></html>')
  })

  test('plain objects are not valid children', async () => {
    await expect(html(<p>{{ a: 1 } as unknown as Renderable}</p>)).rejects.toThrow(ViewRenderError)
    await expect(html(<p>{{ a: 1 } as unknown as Renderable}</p>)).rejects.toThrow('found: object with keys {a}')
  })

  test('render errors are server errors (reported, 500, message hidden unless debug)', async () => {
    await expect(html(<p>{{ a: 1 } as unknown as Renderable}</p>)).rejects.toMatchObject({ kind: 'Server', status: 500, name: 'ViewRenderError' })
  })
})

describe('escaping', () => {
  test('e() follows Laravel (ENT_QUOTES, double-encodes, Htmlable passes through, null is empty)', () => {
    expect(e(`<a href="x">Tom & Jerry's</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#039;s&lt;/a&gt;')
    expect(e('&amp;')).toBe('&amp;amp;')
    expect(e(new HtmlString('<b>ok</b>'))).toBe('<b>ok</b>')
    expect(e(null)).toBe('')
    expect(e(5)).toBe('5')
  })

  test('text children are escaped', async () => {
    const name = '<script>alert(1)</script>'
    expect(await html(<p>Hello {name}</p>)).toBe('<p>Hello &lt;script&gt;alert(1)&lt;/script&gt;</p>')
  })

  test('raw() and HtmlString render unescaped', async () => {
    expect(await html(<div>{raw('<em>trusted</em>')}</div>)).toBe('<div><em>trusted</em></div>')
    expect(await html(<div>{new HtmlString('<hr>')}</div>)).toBe('<div><hr></div>')
  })

  test('dangerouslySetInnerHTML sets the inner markup and excludes children', async () => {
    expect(await html(<script dangerouslySetInnerHTML={{ __html: 'if (a < b) go()' }} />)).toBe('<script>if (a < b) go()</script>')
    await expect(html(<div dangerouslySetInnerHTML={{ __html: 'x' }}>y</div>)).rejects.toThrow('both children and dangerouslySetInnerHTML')
  })

  test('attribute values are always escaped, HtmlString included', async () => {
    const evil = `"><script>x</script>`
    expect(await html(<a title={evil} />)).toBe('<a title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"></a>')
    expect(await html(<a title={raw('"x"')} />)).toBe('<a title="&quot;x&quot;"></a>')
  })

  test('attribute and tag names are validated, not escaped (spread props can be hostile)', async () => {
    const hostile = { 'x onmouseover': 'alert(1)' }
    await expect(html(<div {...hostile} />)).rejects.toThrow('Invalid attribute name [x onmouseover]')
    await expect(html(<div {...{ 'a"b': 1 }} />)).rejects.toThrow(ViewRenderError)
    const Tag = 'div onclick=x'
    await expect(html(<Tag />)).rejects.toThrow('Invalid tag name [div onclick=x]')
  })
})

describe('attributes', () => {
  test("React's SVG camelCase props become SVG attributes", async () => {
    expect(
      await html(<path strokeWidth={2} strokeLinecap="round" stopColor="#fff" clipPath="url(#a)" fillRule="evenodd" xlinkHref="#i" />),
    ).toBe('<path stroke-width="2" stroke-linecap="round" stop-color="#fff" clip-path="url(#a)" fill-rule="evenodd" xlink:href="#i"></path>')
  })

  test("all of React's other SVG names are mapped too", async () => {
    const names: Record<string, string> = {
      accentHeight: 'accent-height', alignmentBaseline: 'alignment-baseline', baselineShift: 'baseline-shift',
      clipRule: 'clip-rule', colorInterpolation: 'color-interpolation', colorInterpolationFilters: 'color-interpolation-filters',
      dominantBaseline: 'dominant-baseline', fillOpacity: 'fill-opacity', floodColor: 'flood-color', floodOpacity: 'flood-opacity',
      fontFamily: 'font-family', fontSize: 'font-size', fontWeight: 'font-weight', imageRendering: 'image-rendering',
      letterSpacing: 'letter-spacing', lightingColor: 'lighting-color', markerEnd: 'marker-end', markerMid: 'marker-mid',
      markerStart: 'marker-start', paintOrder: 'paint-order', panose1: 'panose-1', pointerEvents: 'pointer-events',
      shapeRendering: 'shape-rendering', stopOpacity: 'stop-opacity', strokeDasharray: 'stroke-dasharray',
      strokeDashoffset: 'stroke-dashoffset', strokeLinejoin: 'stroke-linejoin', strokeMiterlimit: 'stroke-miterlimit',
      strokeOpacity: 'stroke-opacity', textAnchor: 'text-anchor', textDecoration: 'text-decoration', textRendering: 'text-rendering',
      transformOrigin: 'transform-origin', unicodeBidi: 'unicode-bidi', vectorEffect: 'vector-effect', wordSpacing: 'word-spacing',
      writingMode: 'writing-mode', xHeight: 'x-height', xlinkActuate: 'xlink:actuate', xlinkArcrole: 'xlink:arcrole',
      xlinkRole: 'xlink:role', xlinkShow: 'xlink:show', xlinkTitle: 'xlink:title', xlinkType: 'xlink:type', xmlBase: 'xml:base',
      xmlLang: 'xml:lang', xmlSpace: 'xml:space', xmlnsXlink: 'xmlns:xlink',
    }
    for (const [prop, attribute] of Object.entries(names)) {
      expect(await html(<g {...{ [prop]: 'v' }} />)).toBe(`<g ${attribute}="v"></g>`)
    }
  })

  test('real SVG camelCase attributes stay as written', async () => {
    expect(await html(<svg viewBox="0 0 24 24" preserveAspectRatio="none" />)).toBe('<svg viewBox="0 0 24 24" preserveAspectRatio="none"></svg>')
    expect(await html(<linearGradient gradientTransform="r" gradientUnits="u" />)).toBe('<linearGradient gradientTransform="r" gradientUnits="u"></linearGradient>')
    expect(await html(<pattern patternUnits="u" patternContentUnits="v" patternTransform="w" />)).toBe('<pattern patternUnits="u" patternContentUnits="v" patternTransform="w"></pattern>')
  })

  test('hyphenated names pass through unchanged', async () => {
    expect(await html(<path stroke-width="2" clip-path="url(#a)" />)).toBe('<path stroke-width="2" clip-path="url(#a)"></path>')
  })

  test('className → class, htmlFor → for', async () => {
    expect(await html(<label className="l" htmlFor="email">E</label>)).toBe('<label class="l" for="email">E</label>')
  })

  test('boolean attributes are present or absent; null and undefined are dropped', async () => {
    expect(await html(<input disabled checked={false} value={undefined} placeholder={null} />)).toBe('<input disabled>')
  })

  test('aria-* and data-* write booleans out', async () => {
    expect(await html(<div aria-hidden={true} data-open={false} />)).toBe('<div aria-hidden="true" data-open="false"></div>')
  })

  test('class accepts arrays and { name: condition } objects, like Blade @class', async () => {
    const active = true
    expect(await html(<p class={['p-4', { 'font-bold': active, hidden: false }, null]} />)).toBe('<p class="p-4 font-bold"></p>')
    expect(await html(<p class="a" className="b" />)).toBe('<p class="a b"></p>')
    expect(await html(<p class={[]} />)).toBe('<p></p>')
  })

  test('style objects become CSS text: kebab-case, px for plain numbers, custom properties kept', async () => {
    expect(await html(<div style={{ marginTop: 4, lineHeight: 1.5, zIndex: 2, opacity: 0, backgroundColor: 'red', '--gap': '1rem', WebkitTransition: 'none', display: undefined }} />)).toBe(
      '<div style="margin-top:4px;line-height:1.5;z-index:2;opacity:0;background-color:red;--gap:1rem;-webkit-transition:none"></div>',
    )
    expect(await html(<div style="color: blue" />)).toBe('<div style="color: blue"></div>')
    expect(await html(<div style={{ fontFamily: `"a" <b>` }} />)).toBe('<div style="font-family:&quot;a&quot; &lt;b&gt;"></div>')
  })

  test('functions (event handlers) are skipped; objects become JSON; dates ISO strings', async () => {
    expect(await html(<button onClick={() => 1}>b</button>)).toBe('<button>b</button>')
    expect(await html(<div x-data={{ open: false }} />)).toBe('<div x-data="{&quot;open&quot;:false}"></div>')
    expect(await html(<time datetime={new Date(Date.UTC(2026, 0, 2))} />)).toBe('<time datetime="2026-01-02T00:00:00.000Z"></time>')
  })

  test('namespaced attributes pass through (o:click for Live, hx-*, x-*)', async () => {
    expect(await html(<button o:click="increment" hx-post="/x">+</button>)).toBe('<button o:click="increment" hx-post="/x">+</button>')
  })
})

describe('components', () => {
  function Greeting({ name }: { name: string }) {
    return <p>Hello, {name}</p>
  }

  test('function components receive props', async () => {
    expect(await html(<Greeting name="Ann" />)).toBe('<p>Hello, Ann</p>')
  })

  test('layouts are components with children', async () => {
    function Layout({ title, children }: { title: string; children?: Renderable }) {
      return <html><head><title>{title}</title></head><body>{children}</body></html>
    }
    expect(await html(<Layout title="Home"><h1>Hi</h1></Layout>)).toBe(
      '<!DOCTYPE html><html><head><title>Home</title></head><body><h1>Hi</h1></body></html>',
    )
  })

  test('async components are awaited, in document order', async () => {
    const order: string[] = []
    async function Slow({ label, ms }: { label: string; ms: number }) {
      await new Promise((resolve) => setTimeout(resolve, ms))
      order.push(label)
      return <b>{label}</b>
    }
    expect(await html(<div><Slow label="a" ms={10} /><Slow label="b" ms={0} /></div>)).toBe('<div><b>a</b><b>b</b></div>')
    expect(order).toEqual(['a', 'b'])
  })

  test('promises can be children', async () => {
    expect(await html(<p>{Promise.resolve('later')}</p>)).toBe('<p>later</p>')
  })

  test('components may return strings, arrays or null', async () => {
    const Text = () => 'a & b'
    const List = () => [<i>1</i>, <i>2</i>]
    const Nothing = () => null
    expect(await html(<div><Text /><List /><Nothing /></div>)).toBe('<div>a &amp; b<i>1</i><i>2</i></div>')
  })

  test('errors thrown by components reject the render', async () => {
    const Broken = () => {
      throw new Error('boom')
    }
    await expect(html(<div><Broken /></div>)).rejects.toThrow('boom')
  })

  test('objects with async render() and toHtml() (views) render as children', async () => {
    const partial = { render: async () => '<nav>menu</nav>', toHtml: () => '' }
    expect(await html(<header>{partial}</header>)).toBe('<header><nav>menu</nav></header>')
  })
})
