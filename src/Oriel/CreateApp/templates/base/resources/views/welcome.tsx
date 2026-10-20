import { app, Auth, config, raw, request, Route, url, vite } from '@orieljs/framework'

// Inlined, so the page needs nothing from public/ or a build: it is the first page of every app.
const shapes = `<linearGradient id="o-left" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a92e6"/><stop offset="1" stop-color="#c93be6"/></linearGradient>
    <linearGradient id="o-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cb0ff"/><stop offset="1" stop-color="#f747ff"/></linearGradient>
    <linearGradient id="o-right" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a4ccff"/><stop offset="1" stop-color="#ff8dff"/></linearGradient>
    <clipPath id="o-arch"><path d="M22 102V60a42 42 0 0 1 84 0v42q0 10-10 10H32q-10 0-10-10Z"/></clipPath>`
const arch = `<g clip-path="url(#o-arch)">
    <rect x="0" y="0" width="47" height="128" fill="url(#o-left)"/>
    <rect x="53" y="0" width="22" height="128" fill="url(#o-front)"/>
    <rect x="81" y="0" width="47" height="128" fill="url(#o-right)"/>
  </g>`

/** The mark's gradients and shape, once per page; each mark below uses it. */
const symbols = `<svg class="symbols" aria-hidden="true"><defs>${shapes}<g id="oriel-mark">${arch}</g></defs></svg>`
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 14 92 100" aria-hidden="true"><use href="#oriel-mark"/></svg>`
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 14 92 100" width="32" height="32"><defs>${shapes}</defs>${arch}</svg>`

/** The page's colors, light then dark (the secondary pill sets its own, further down). */
const colors: Record<string, [light: string, dark: string]> = {
  ink: ['#16131f', '#fff'],
  body: ['#4a4558', '#c3c3c3'],
  muted: ['#68637b', '#a3a3a3'],
  faint: ['#68637b', '#9393a2'],
  accent: ['#7047ba', '#ba94ff'],
  em: ['#7047ba', '#ba94ff'],
  index: ['#7c52c9', '#a580f0'],
  dot: ['#3fc22a', '#74ec5a'],
  base: ['#f8f5fc', '#0a0a10'],
  glow: ['#e2d3fb', '#3b2463'],
  mid: ['#eee6fb', '#1c1430'],
  edge: ['#f8f5fc', '#07070d'],
  dawn: ['rgb(255 206 240 / .6)', 'transparent'],
  star: ['rgb(112 71 186 / .38)', 'rgb(255 255 255 / .85)'],
  'star-dim': ['rgb(112 71 186 / .2)', 'rgb(255 255 255 / .4)'],
  orbit: ['rgb(76 39 142 / .22)', 'rgb(255 255 255 / .22)'],
  rule: ['#e4dcf3', '#22222c'],
  panel: ['rgb(255 255 255 / .72)', 'rgb(33 33 33 / .85)'],
  'panel-border': ['#e4dcf3', 'transparent'],
  'primary-from': ['#8a62d6', '#fff'],
  'primary-to': ['#4c278e', '#d9c3ff'],
  'primary-text': ['#fff', '#4c278e'],
  'primary-drop': ['rgb(76 39 142 / .55)', 'rgb(186 148 255 / .55)'],
  'edge-drop': ['rgb(40 24 80 / .3)', 'rgb(0 0 0 / .5)'],
  'wordmark-from': ['#16131f', '#fff'],
  'wordmark-to': ['#7047ba', '#b9a6dd'],
}
const palette = (theme: 0 | 1) => Object.entries(colors).map(([name, pair]) => `--${name}: ${pair[theme]};`).join(' ')

// Light, unless the `appearance` cookie pins Dark (class "dark" on <html>) or, without the cookie, the system is dark:
// no script, and plain custom properties, so browsers without light-dark() get both themes too.
const css = `
:root { color-scheme: light dark; ${palette(0)}
  --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
:root.light { color-scheme: light; }
:root.dark { color-scheme: dark; ${palette(1)} }
@media (prefers-color-scheme: dark) { :root:not(.light) { ${palette(1)} } }
* { box-sizing: border-box; margin: 0; }
.symbols { position: absolute; width: 0; height: 0; }
html { background: var(--base); }
body { min-height: 100vh; color: var(--ink); font: 400 16px/1.6 var(--sans); position: relative; isolation: isolate; overflow-x: hidden;
  background: radial-gradient(ellipse 60% 45% at 82% 100%, var(--dawn), transparent 70%),
    radial-gradient(ellipse 70% 60% at 30% 25%, var(--glow) 0%, var(--mid) 45%, var(--edge) 85%) var(--base); }
body::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background-image: radial-gradient(1.5px 1.5px at 43px 71px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 197px 233px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 331px 37px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(2px 2px at 467px 311px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 101px 419px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1px 1px at 557px 163px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1px 1px at 263px 131px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1.5px 1.5px at 619px 467px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 787px 59px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 149px 613px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(2px 2px at 431px 691px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1px 1px at 709px 283px, var(--star) 50%, transparent 51%),
    radial-gradient(1.5px 1.5px at 941px 197px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1px 1px at 523px 857px, var(--star) 50%, transparent 51%),
    radial-gradient(1px 1px at 1087px 593px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(2px 2px at 359px 421px, var(--star-dim) 50%, transparent 51%),
    radial-gradient(1px 1px at 23px 787px, var(--star) 50%, transparent 51%);
  background-size: 613px 547px, 613px 547px, 613px 547px, 613px 547px, 613px 547px, 613px 547px,
    877px 719px, 877px 719px, 877px 719px, 877px 719px, 877px 719px, 877px 719px,
    1153px 941px, 1153px 941px, 1153px 941px, 1153px 941px, 1153px 941px; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 32px; }
.brand { display: flex; align-items: center; gap: 10px; font: 300 20px var(--sans); }
.brand svg { width: 26px; height: 28px; }
nav { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: center; }
.pill { display: inline-flex; align-items: center; border-radius: 40px; padding: 10px 26px; font: 600 15px/1.4 var(--sans); text-decoration: none; transition: filter .15s; }
.pill:hover { filter: brightness(1.06); }
.pill.primary { background: linear-gradient(to bottom, var(--primary-from), var(--primary-to)); color: var(--primary-text);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / .35), 0 1px 0 var(--edge-drop), 0 4px 10px -6px var(--primary-drop); }
.pill.secondary { background: linear-gradient(to bottom, #5b35a3, #301e4f); color: #e9dcff;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / .15), 0 1px 0 var(--edge-drop), 0 4px 10px -6px rgb(48 30 79 / .4); }
:root.light .pill.secondary { background: linear-gradient(to bottom, #fff, #f3edfc); color: #4c278e;
  box-shadow: inset 0 1px 0 #fff, inset 0 0 0 1px #e4dcf3, 0 1px 0 rgb(40 24 80 / .1), 0 4px 10px -6px rgb(76 39 142 / .28); }
@media (prefers-color-scheme: light) {
  :root:not(.dark) .pill.secondary { background: linear-gradient(to bottom, #fff, #f3edfc); color: #4c278e;
    box-shadow: inset 0 1px 0 #fff, inset 0 0 0 1px #e4dcf3, 0 1px 0 rgb(40 24 80 / .1), 0 4px 10px -6px rgb(76 39 142 / .28); } }
.pill.ghost { color: var(--body); font-weight: 500; padding: 10px 16px; }
.pill.ghost:hover { color: var(--ink); }
.top .pill.primary { padding: 7px 20px; font-size: 14px; }
.hero { display: grid; justify-items: center; text-align: center; gap: 22px; padding: 40px 32px 56px; }
.mark { position: relative; width: 210px; height: 150px; display: grid; place-items: center; }
.mark svg { position: relative; width: 92px; height: 100px; }
.orbit { position: absolute; border: 1px solid var(--orbit); border-radius: 50%; }
.orbit.wide { width: 230px; height: 84px; transform: rotate(-12deg); }
.orbit.tall { width: 200px; height: 120px; transform: rotate(14deg); }
h1 { font: 300 76px/1 var(--sans); letter-spacing: .5px; background: linear-gradient(to bottom, var(--wordmark-from) 20%, var(--wordmark-to));
  -webkit-background-clip: text; background-clip: text; color: transparent; }
.run { font-size: 14px; color: var(--body); }
.run::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 8px; vertical-align: 1px; border-radius: 50%; background: var(--dot); }
.lead { font-size: 19px; line-height: 1.6; color: var(--body); max-width: 640px; }
.lead em { font-style: normal; color: var(--em); font-weight: 600; }
main > .body { max-width: 900px; margin: 0 auto; padding: 0 32px 56px; display: grid; gap: 48px; }
h2 { font: 600 28px/1.1 var(--sans); margin-bottom: 16px; width: fit-content; background: linear-gradient(to bottom, var(--wordmark-from) 20%, var(--wordmark-to));
  -webkit-background-clip: text; background-clip: text; color: transparent; }
ol { list-style: none; padding: 22px 24px; display: grid; gap: 12px; border-radius: 18px; background: var(--panel); border: 1px solid var(--panel-border); }
li { display: flex; gap: 14px; align-items: baseline; color: var(--body); }
li b { font: 600 13px var(--mono); color: var(--index); min-width: 18px; }
code { font-family: var(--mono); font-size: .92em; color: var(--accent); }
.features { display: grid; grid-template-columns: 1fr 1fr; gap: 26px 28px; }
.feature { display: flex; gap: 14px; }
.feature::before { content: ""; flex: none; width: 34px; height: 34px; border-radius: 10px; background: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Ccircle%20cx%3D%226%22%20cy%3D%2219%22%20r%3D%222.2%22%2F%3E%3Ccircle%20cx%3D%2218%22%20cy%3D%225%22%20r%3D%222.2%22%2F%3E%3Cpath%20d%3D%22M8.2%2019H16a3.5%203.5%200%200%200%200-7H8a3.5%203.5%200%200%201%200-7h7.8%22%2F%3E%3C%2Fsvg%3E") center / 20px no-repeat, linear-gradient(to bottom, #a4ccff, #6cb0ff 35%, #c93be6);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / .55), inset 0 -3px 6px rgb(0 0 0 / .2), 0 6px 14px -6px rgb(247 71 255 / .5); }
.feature:nth-child(2)::before { background: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cellipse%20cx%3D%2212%22%20cy%3D%225.5%22%20rx%3D%227.5%22%20ry%3D%222.8%22%2F%3E%3Cpath%20d%3D%22M4.5%205.5v13c0%201.55%203.36%202.8%207.5%202.8s7.5-1.25%207.5-2.8v-13%22%2F%3E%3Cpath%20d%3D%22M4.5%2012c0%201.55%203.36%202.8%207.5%202.8s7.5-1.25%207.5-2.8%22%2F%3E%3C%2Fsvg%3E") center / 20px no-repeat, linear-gradient(to bottom, #e3d4ff, #ba94ff 35%, #7047ba); }
.feature:nth-child(3)::before { background: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%209%204.5-9%204.5-9-4.5z%22%2F%3E%3Cpath%20d%3D%22m3%2012%209%204.5%209-4.5%22%2F%3E%3Cpath%20d%3D%22m3%2016.5%209%204.5%209-4.5%22%2F%3E%3C%2Fsvg%3E") center / 20px no-repeat, linear-gradient(to bottom, #ffc2ff, #ff8dff 35%, #9466e7); }
.feature:nth-child(4)::before { background: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%228.5%22%2F%3E%3Cpath%20d%3D%22m8.5%2012.2%202.4%202.4%204.8-4.9%22%2F%3E%3C%2Fsvg%3E") center / 20px no-repeat, linear-gradient(to bottom, #b8f5a8, #74ec5a 40%, #2f9a1e); }
h3 { font: 600 18px/1.4 var(--sans); }
.feature p { color: var(--muted); font-size: 15px; }
footer { display: flex; justify-content: space-between; gap: 12px; color: var(--faint); font-size: 13px; padding: 20px 32px; border-top: 1px solid var(--rule); }
@media (max-width: 640px) { .top { padding: 16px 20px; } .hero { padding: 24px 20px 40px; } h1 { font-size: 60px; }
  main > .body { padding: 0 20px 40px; } .features { grid-template-columns: 1fr; } footer { padding: 20px; } }
@media (forced-colors: active) { h1, h2 { background: none; color: CanvasText; } }
`

/** Log in and Register for guests, or Dashboard once signed in, when the app has a login route (the starter kits). */
async function AuthLinks() {
  if (!Route.has('login')) return null
  return (
    <nav aria-label="Account">
      {(await Auth.check()) ? (
        <a class="pill primary" href={url('/dashboard', {}, false)}>Dashboard</a>
      ) : (
        <>
          <a class="pill ghost" href={url().route('login', undefined, false)}>Log in</a>
          {Route.has('register') ? <a class="pill primary" href={url().route('register', undefined, false)}>Register</a> : null}
        </>
      )}
    </nav>
  )
}

/** "Oriel 0.1.0 · Node 24.19.0 · local": what this app runs on. */
function versions(): string {
  const runtime = process.versions.bun === undefined ? `Node ${process.versions.node}` : `Bun ${process.versions.bun}`
  return `Oriel ${app().version} · ${runtime} · ${app().environment()}`
}

export default function Welcome() {
  const name = String(config('app.name', 'Oriel'))
  // The kits' Settings → Appearance writes this cookie; light or dark pins the page, anything else follows the system.
  const choice = request().cookie('appearance')
  return (
    <html lang="en" class={choice === 'light' || choice === 'dark' ? choice : undefined}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{name}</title>
        <link rel="icon" href={`data:image/svg+xml,${encodeURIComponent(favicon)}`} type="image/svg+xml" />
        {/* The request's CSP nonce, when the app sets one (vite().useCspNonce()). */}
        <style nonce={vite().cspNonce()}>{raw(css)}</style>
      </head>
      <body>
        {raw(symbols)}
        <header class="top">
          <span class="brand">{raw(mark)}{name}</span>
          <AuthLinks />
        </header>
        <main>
          <section class="hero">
            <div class="mark">
              <span class="orbit wide"></span>
              <span class="orbit tall"></span>
              {raw(mark)}
            </div>
            <h1>Oriel</h1>
            <p class="run">Your app is running · {versions()}</p>
            <p class="lead">
              A <em>Laravel-style</em>, <em>full-stack</em> TypeScript framework for <em>Node</em> and <em>Bun</em>. Routing, models, queues, mail
              and auth, typed all the way down.
            </p>
            <nav aria-label="Oriel">
              <a class="pill primary" href="https://orieljs.vercel.app/docs">Documentation</a>
              <a class="pill secondary" href="https://www.npmjs.com/package/@orieljs/framework?activeTab=versions">Release notes</a>
            </nav>
          </section>
          <div class="body">
            <section>
              <h2>Next steps</h2>
              <ol>
                <li><b>01</b><span>Edit <code>routes/web.ts</code> to add your first route.</span></li>
                <li><b>02</b><span>Run <code>node oriel make:model Post -m</code>, then <code>node oriel migrate</code>.</span></li>
                <li><b>03</b><span>Run your tests with <code>node oriel test</code>.</span></li>
              </ol>
            </section>
            <section class="features" aria-label="Features">
              <div class="feature"><div><h3>Routing</h3><p>Named routes, groups, resources and model binding.</p></div></div>
              <div class="feature"><div><h3>Database</h3><p>Models, migrations and factories on SQLite, Postgres and MySQL.</p></div></div>
              <div class="feature"><div><h3>Queues</h3><p>Jobs, mail and notifications on the database or Redis.</p></div></div>
              <div class="feature"><div><h3>Testing</h3><p>HTTP tests, fakes and a fresh database for every test.</p></div></div>
            </section>
          </div>
        </main>
        <footer>
          <span>{name}</span>
          <span>Oriel {app().version}</span>
        </footer>
      </body>
    </html>
  )
}
