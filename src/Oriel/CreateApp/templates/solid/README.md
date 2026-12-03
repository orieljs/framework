# Oriel with Solid

A new [Oriel](https://orieljs.vercel.app) application with the Solid starter kit: sign-up, log-in, email
verification, password reset, a dashboard and profile, password, two-factor and appearance settings, in light and dark, as
[Inertia](https://inertiajs.com) pages written in [Solid](https://www.solidjs.com) and rendered on the server.

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` runs the first five steps for you; from a clone, run them
yourself:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    pnpm build
    node oriel serve

Then open http://localhost:8000. With Bun, use `bun oriel` instead of `node oriel`.

While you work on the pages, run Vite next to the server, so changes reload in the browser:

    pnpm dev
    node oriel serve --watch

Vite renders the pages on the server too. Right after it starts, the first pages can come back rendered in the
browser only, while `@inertiajs/vite` warms up (it says "SSR skipped").

## Server-side rendering

`pnpm build` builds the browser bundle and the server bundle (`resources/js/ssr.tsx`). In production, start the SSR
server next to the app:

    node oriel inertia:start-ssr

With Bun, run `bun oriel inertia:start-ssr --runtime=bun`. Without the SSR server, the pages render in the browser.

It listens on the port of `INERTIA_SSR_URL` (`http://127.0.0.1:13714` by default). Set `INERTIA_SSR_ENABLED=false`
to render in the browser only.

## Where things are

- `resources/js/pages`: one Solid component per Inertia page (`Auth/Login.tsx`, `Dashboard.tsx`,
  `Settings/Profile.tsx`, …). The controllers in `app/Http/Controllers` render them with `inertia('<name>', props)`.
- `resources/js/layouts`: `AuthLayout` wraps the auth pages; `AppLayout` (the sidebar and the top bar) and
  `SettingsLayout` (the settings tabs) are persistent layouts, set with `Page.layout = AppLayout` or
  `[AppLayout, SettingsLayout]`, so they stay mounted while you move between pages. A page inside `AppLayout` names
  itself with `<PageTitle title="…" />`: the document's title and the breadcrumb.
- `resources/js/components`: `NavLink` (a link marked `aria-current="page"` on its route, or `aria-current="true"`
  within its section, as Settings is on the settings pages), `SidebarNav`, `UserMenu`, `AppearanceSwitch`, `Icon`,
  `Brand`, `CopyButton`, `InputError`, `HeadingSmall` and the `DeleteUser` section.
  `lib/appearance.ts` holds the Light / Dark / System setting as a signal (`useAppearance()`), and `lib/two-factor.ts`
  the two-factor page's requests for its QR code, setup key and recovery codes.
- `resources/css/app.css`: Tailwind CSS v4 with Oriel's theme and the component classes the pages use (`btn`,
  `card`, `field`, `input`, …). The pages use only these classes and the theme's utilities, with no `style`
  attributes.

`pnpm typecheck` regenerates the route and page types (`resources/js/oriel/`), so `route('dashboard')` and each
page's props are checked against the server.

## Mail

New accounts verify their email address before they reach the dashboard. In `local`, `MAIL_MAILER=log` writes each
mail, the verification and password-reset links included, to `storage/logs/oriel.log` (or `storage/logs/mail.log`
with `MAIL_LOG_CHANNEL=mail`). Set a real mailer in `.env` to send them.

## Tests

`node oriel test` runs the suite, and `pnpm test:bun` runs the same suite on Bun:

    node oriel test
    pnpm test:bun
