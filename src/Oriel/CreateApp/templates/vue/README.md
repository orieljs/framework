# Oriel

A new [Oriel](https://orieljs.vercel.app) application with the Vue starter kit: registration, login, email
verification, password reset, a dashboard and profile, password, two-factor and appearance settings in light and dark, rendered
with Vue 3 through Inertia ([`@orieljs/inertia-vue`](https://www.npmjs.com/package/@orieljs/inertia-vue)) and
server-side rendering.

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` runs the first five steps for you; from a clone, run them
yourself:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    pnpm build
    node oriel serve

Then open http://localhost:8000. While you work, run `pnpm dev` (Vite) in a second terminal next to
`node oriel serve --watch`. With Bun, use `bun oriel` instead of `node oriel`.

Vite renders the pages on the server too. Right after it starts, the first pages can come back rendered in the
browser only, while `@inertiajs/vite` warms up (it says "SSR skipped").

## Where things are

- `resources/js/pages`: one Vue component per Inertia page (`Auth/Login.vue`, `Dashboard.vue`,
  `Settings/Profile.vue`, …), named as the controllers render them (`inertia('Auth/Login', …)`).
- `resources/js/layouts`: `AuthLayout`, `AppLayout` (the sidebar and the top bar) and `SettingsLayout`; each page
  wraps itself in its layout.
- `resources/js/components`: `NavLink`, `SidebarNav`, `UserMenu`, `AppearanceSwitch`, `Icon`, `Brand`, `CopyButton`,
  `InputError`, `HeadingSmall` and `DeleteUser`; `resources/js/composables/useAppearance.ts` holds the Light / Dark /
  System setting.
- `resources/js/lib/two-factor.ts`: the two-factor page's requests for its QR code, setup key and recovery codes.
- `resources/views/app.tsx`: the root view, the HTML document of the first visit.
- `app/Http/Controllers`, `routes/auth.ts`, `routes/settings.ts`: the server side.

Pages read their props with `usePage<'Auth/Login'>()`, typed from the controllers by `node oriel inertia:types`;
templates can also read the shared props as `$page.props.auth.user`. Links use `route('dashboard')`, and
`isCurrentRoute('dashboard')` marks the active one (`aria-current="page"`).

## Styling

Tailwind CSS v4 with the Oriel theme in `resources/css/app.css`: the theme's colours (`text-glow-violet`,
`bg-graphite`, …), type scale (`text-heading`, …) and the component classes `.btn`, `.card`, `.field`, `.label`,
`.input`, `.error`, `.status`, `.link` and `.nav-link`. The components use no `<style>` blocks; one that uses `@apply`
or theme utilities needs an `@reference` to `resources/css/app.css` at its top, relative to the file
(`@reference '../../css/app.css';` from `components/`).

## Server-side rendering

`pnpm build` builds the browser bundle and the SSR bundle (`bootstrap/ssr`). In production, run the SSR server next
to the app:

    node oriel inertia:start-ssr
    node oriel serve

`INERTIA_SSR_URL` sets where it listens (default `http://127.0.0.1:13714`), and `INERTIA_SSR_ENABLED=false` turns
server-side rendering off. Without the SSR server the pages still render in the browser. While `pnpm dev` runs, Vite's
dev server renders them instead.

## Mail

The `log` mailer is the default, so in development the verification and password-reset mails, links included, are
written to `storage/logs/oriel.log` (or to `storage/logs/mail.log` with `MAIL_LOG_CHANNEL=mail`). Set `MAIL_MAILER`
and the `MAIL_*` settings in `.env` to send real mail.

## Tests

`node oriel test` runs the suite, `pnpm test:bun` runs the same suite on Bun, and `pnpm typecheck` checks the server
code, then the Vue components (vue-tsc):

    node oriel test
    pnpm test:bun
    pnpm typecheck
