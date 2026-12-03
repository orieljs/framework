# Oriel

A new [Oriel](https://orieljs.vercel.app) application, built on
[`@orieljs/framework`](https://www.npmjs.com/package/@orieljs/framework), with the Angular starter kit: registration,
login, email verification, password reset, a dashboard and profile, password, two-factor and appearance settings, in light and
dark, as Inertia pages written in Angular.

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` runs the first five steps for you; from a clone, run them
yourself:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    pnpm build
    node oriel serve

Then open http://localhost:8000. With Bun, use `bun oriel` instead of `node oriel`. While you work on the pages, run
`pnpm dev` next to `node oriel serve --watch`: Vite serves the Angular code and reloads it as you edit.

New accounts must verify their email address before they reach the dashboard. Out of the box the mailer is `log`, so
the verification and password reset mails, links included, are written to `storage/logs/oriel.log` instead of being
sent. Set `MAIL_MAILER` (and the SMTP settings) in `.env` to send real mail.

## Where things are

- `resources/js/pages/`: the Inertia pages, one standalone component per page (`Auth/Login.component.ts`,
  `Dashboard.component.ts`, `Settings/Appearance.component.ts`, …). A page receives its props as signal `input()`s,
  reads the shared props (`auth.user`, `name`) with `usePage()` and sets its title with `PageTitleService`.
- `resources/js/layouts/`: `AppLayout` (the sidebar and the top bar) and `SettingsLayout` (the settings tabs), set on
  a page with `static layout`, so they stay mounted between visits; `AuthLayout` (the sky and the card) wraps the
  auth pages' forms.
- `resources/js/components/`: `Icon`, `Brand`, `NavLink`, `SidebarNav`, `UserMenu`, `AppearanceSwitch`,
  `CopyButton`, `InputError` and `DeleteUser`.
- `resources/js/services/`: `AppearanceService` (the Light / Dark / System setting as a signal) and
  `PageTitleService` (the document's title and the breadcrumb).
- `resources/js/appearance.ts`, `menus.ts`, `names.ts`, `checklist.ts`: the browser code every kit shares.
- `resources/js/lib/two-factor.ts`: the two-factor page's requests for its QR code, setup key and recovery codes.
- `resources/views/app.tsx`: the HTML page every Inertia response starts from.
- `app/Http/Controllers/`, `routes/` and `tests/Feature/`: the server side of the pages.

The pages are styled with Tailwind CSS and the Oriel theme in `resources/css/app.css`; Angular components use classes
only, no component `styles`. The Angular kit renders in the browser only: it has no server-side rendering.

## Checks

`pnpm typecheck` checks the server code, then the Angular code with strict templates. `node oriel test` runs the
suite, and `pnpm test:bun` runs the same suite on Bun:

    pnpm typecheck
    node oriel test
    pnpm test:bun
