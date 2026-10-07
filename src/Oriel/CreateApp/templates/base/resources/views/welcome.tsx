import { Auth, config, raw, Route, url } from '@orieljs/framework'

// Inlined: the dev server doesn't serve public/ yet.
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 196" width="200" height="196" role="img" aria-label="Oriel">
  <defs>
    <linearGradient id="o-left" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a92e6"/><stop offset="1" stop-color="#c93be6"/></linearGradient>
    <linearGradient id="o-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cb0ff"/><stop offset="1" stop-color="#f747ff"/></linearGradient>
    <linearGradient id="o-right" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a4ccff"/><stop offset="1" stop-color="#ff8dff"/></linearGradient>
    <clipPath id="o-arch"><path d="M22 102V60a42 42 0 0 1 84 0v42q0 10-10 10H32q-10 0-10-10Z"/></clipPath>
  </defs>
  <g transform="translate(36 0)" clip-path="url(#o-arch)">
    <rect x="0" y="0" width="47" height="128" fill="url(#o-left)"/>
    <rect x="53" y="0" width="22" height="128" fill="url(#o-front)"/>
    <rect x="81" y="0" width="47" height="128" fill="url(#o-right)"/>
  </g>
  <text x="100" y="180" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="300" font-size="48" letter-spacing=".5" fill="#ffffff">Oriel</text>
</svg>`

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 14 92 100" width="32" height="32" role="img" aria-label="Oriel">
  <defs>
    <linearGradient id="o-left" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a92e6"/><stop offset="1" stop-color="#c93be6"/></linearGradient>
    <linearGradient id="o-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cb0ff"/><stop offset="1" stop-color="#f747ff"/></linearGradient>
    <linearGradient id="o-right" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a4ccff"/><stop offset="1" stop-color="#ff8dff"/></linearGradient>
    <clipPath id="o-arch"><path d="M22 102V60a42 42 0 0 1 84 0v42q0 10-10 10H32q-10 0-10-10Z"/></clipPath>
  </defs>
  <g clip-path="url(#o-arch)">
    <rect x="0" y="0" width="47" height="128" fill="url(#o-left)"/>
    <rect x="53" y="0" width="22" height="128" fill="url(#o-front)"/>
    <rect x="81" y="0" width="47" height="128" fill="url(#o-right)"/>
  </g>
</svg>`

const css = `
:root { color-scheme: dark; --void:#05050b; --canvas:#1a1a1a; --graphite:#212121; --white:#fff; --ash:#c3c3c3; --dim:#a3a3a3; --fog:#999;
  --glow:#ba94ff; --twilight:#301e4f; --green:#74ec5a; --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
* { box-sizing: border-box; margin: 0; }
html { background: var(--void); }
body { background: var(--canvas); color: var(--white); font: 400 16px/1.7 var(--sans); max-width: 1200px; margin: 0 auto; min-height: 100vh; }
header { max-width: 900px; margin: 0 auto; padding: 20px 20px 0; display: flex; justify-content: flex-end; gap: 12px; }
main { max-width: 900px; margin: 0 auto; padding: 80px 20px; display: grid; gap: 80px; }
.hero { display: grid; justify-items: center; gap: 32px; text-align: center; }
.hero svg { width: 180px; height: auto; }
.intro { font-size: 20px; line-height: 1.5; color: var(--ash); max-width: 700px; }
.intro em { font-style: normal; color: var(--glow); }
.pills { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; }
.pill { border-radius: 40px; padding: 10px 30px; font: 500 16px/1.4 var(--sans); text-decoration: none; }
.pill.primary { background: var(--twilight); color: var(--glow); }
.pill.ghost { color: var(--fog); }
.pill:hover { color: var(--white); }
h2 { font: 600 36px/1.1 var(--sans); color: var(--green); margin-bottom: 20px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 30px 20px; }
.grid h3 { font: 600 21px/1.4 var(--sans); }
.grid p { color: var(--dim); }
.next { background: var(--graphite); border-radius: 18px; padding: 20px; display: grid; gap: 12px; }
code { font-family: var(--mono); color: var(--glow); }
footer { color: var(--dim); font-size: 14px; text-align: center; padding-bottom: 40px; }
@media (max-width: 640px) { .grid { grid-template-columns: 1fr; } }
`

/** Log in and Register for guests, or Dashboard once signed in, when the app has a login route (the starter kits). */
async function AuthLinks() {
  if (!Route.has('login')) return null
  return (
    <header>
      {(await Auth.check()) ? (
        <a class="pill primary" href={url('/dashboard', {}, false)}>Dashboard</a>
      ) : (
        <>
          <a class="pill ghost" href={url().route('login', undefined, false)}>Log in</a>
          {Route.has('register') ? <a class="pill primary" href={url().route('register', undefined, false)}>Register</a> : null}
        </>
      )}
    </header>
  )
}

export default function Welcome() {
  const name = String(config('app.name', 'Oriel'))
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{name}</title>
        <link rel="icon" href={`data:image/svg+xml,${encodeURIComponent(favicon)}`} type="image/svg+xml" />
        <style>{raw(css)}</style>
      </head>
      <body>
        <AuthLinks />
        <main>
          <section class="hero">
            {raw(logo)}
            <p class="intro">
              Your <em>Oriel</em> application is running. A <em>Laravel-style</em> framework for <em>TypeScript</em>, on Node.js and Bun.
            </p>
            <nav class="pills">
              <a class="pill primary" href="https://github.com/orieljs/framework">Documentation</a>
              <a class="pill ghost" href="https://github.com/orieljs/framework/releases">Release notes</a>
            </nav>
          </section>
          <section>
            <h2>Next steps</h2>
            <div class="next">
              <p>Edit <code>routes/web.ts</code> to add your first route.</p>
              <p>Run <code>node oriel make:model Post -m</code>, then <code>node oriel migrate</code>.</p>
              <p>Run your tests with <code>node oriel test</code>.</p>
            </div>
          </section>
          <section class="grid">
            <div><h3>Routing</h3><p>Named routes, groups, resources and model binding.</p></div>
            <div><h3>Database</h3><p>A query builder, models, migrations and factories on SQLite, Postgres and MySQL.</p></div>
            <div><h3>Queues</h3><p>Jobs, mail and notifications on the database or Redis.</p></div>
            <div><h3>Testing</h3><p>HTTP tests, fakes and a fresh database for every test.</p></div>
          </section>
        </main>
        <footer>{name}</footer>
      </body>
    </html>
  )
}
