# Oriel

A new [Oriel](https://orieljs.vercel.app) application with the Svelte starter kit: registration, log in, email
verification, password reset, a dashboard and profile, password, two-factor and appearance settings, in light and dark, as
[Svelte 5](https://svelte.dev) pages served through [Inertia](https://inertiajs.com), rendered on the server, and
styled with Tailwind CSS.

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

New accounts confirm their email address before they reach the dashboard. The `log` mailer (`MAIL_MAILER=log` in
`.env`) writes every mail, the verification and password reset links included, to `storage/logs/oriel.log`; set the
`MAIL_*` variables to send real mail.

## Development

Run Vite, with hot module replacement, next to the server while you work, so pages update as you save. Start the
server in a second terminal:

    pnpm dev
    node oriel serve --watch

Vite renders the pages on the server too. Right after it starts, the first pages can come back rendered in the
browser only, while `@inertiajs/vite` warms up (it says "SSR skipped").

The Svelte code lives in `resources/js`:

- `pages/`: one component per Inertia page (`Auth/Login.svelte`, `Dashboard.svelte`, `Settings/Profile.svelte`,
  `Settings/Appearance.svelte`, ...). A controller's `inertia('Settings/Profile', props)` renders
  `pages/Settings/Profile.svelte`, and `PageProps<'Settings/Profile'>` types its props.
- `layouts/`: `AuthLayout` (the sky and the card), `AppLayout` (the sidebar and the top bar) and `SettingsLayout`
  (the settings tabs). Each page wraps itself in its layout.
- `components/`: `Icon`, `Brand`, `NavLink`, `SidebarNav`, `UserMenu`, `AppearanceSwitch`, `CopyButton`, `AppHead`
  (the page's title), `HeadingSmall`, `InputError` and `DeleteUser`.
- `lib/appearance.svelte.ts`: `useAppearance()`, the Light / Dark / System setting as a rune, for the switches.
- `lib/two-factor.ts`: the two-factor page's requests for its QR code, setup key and recovery codes.
- `appearance.ts`, `menus.ts`, `names.ts` and `checklist.ts`: the browser code every kit shares.
- `app.ts` and `ssr.ts`: the browser and server entries.

Use `<svelte:head>` for a page's `<title>`, and `route('profile.edit')` for URLs and `isCurrentRoute('dashboard')`
for active links (both from `@orieljs/inertia-svelte`). `node oriel route:types` and `node oriel inertia:types`
regenerate the route and page types (`pnpm typecheck` runs both, then `tsc` and `svelte-check`).

The styles are Tailwind utilities and the component classes (`btn`, `card`, `input`, ...) of the shared theme in
`resources/css/app.css`. The kit has no `<style>` blocks; a component `<style>` block that uses `@apply` or the
theme's utilities needs an `@reference` to `app.css` first, relative to the file (`'../../css/app.css'` in `layouts/`
and `components/`, `'../../../css/app.css'` in `pages/Auth/`).

## Server-side rendering

`pnpm build` builds the browser bundle (`public/build`) and the server bundle (`bootstrap/ssr`). In production, run
the SSR server next to the app:

    node oriel inertia:start-ssr
    node oriel serve

It listens on the port of `INERTIA_SSR_URL` (`http://127.0.0.1:13714` by default). While `pnpm dev` runs, Vite renders
the pages on the server instead. If no SSR server answers, pages render in the browser only.

## Tests

`node oriel test` runs the suite, `pnpm test:bun` runs the same suite on Bun, and `pnpm typecheck` checks the code:

    node oriel test
    pnpm test:bun
    pnpm typecheck
