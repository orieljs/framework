# Oriel with React

A new [Oriel](https://orieljs.vercel.app) application from the React starter kit: registration, login, email
verification, password reset, a dashboard and profile, password, two-factor and appearance settings, in light and dark. The pages are React 19 components served through Inertia
([`@orieljs/inertia-react`](https://www.npmjs.com/package/@orieljs/inertia-react)), rendered on the server and styled
with Tailwind CSS and the Oriel theme.

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` installs, sets the key, migrates and builds for you; from a
clone, run:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    pnpm build

Then start the app, and open http://localhost:8000. With Bun, use `bun oriel` instead of `node oriel`:

    node oriel serve

While you work on the pages, run Vite's dev server next to `node oriel serve --watch` instead of `pnpm build`:

    pnpm dev

Vite renders the pages on the server too. Right after it starts, the first pages can come back rendered in the
browser only, while `@inertiajs/vite` warms up (it says "SSR skipped").

## Server-side rendering

`pnpm build` builds the browser bundle and the SSR bundle (`bootstrap/ssr`). In production, run the SSR server next
to the app (on Bun, `bun oriel inertia:start-ssr --runtime=bun`):

    node oriel inertia:start-ssr
    node oriel serve

`INERTIA_SSR_URL` sets where it listens (default `http://127.0.0.1:13714`), and `INERTIA_SSR_ENABLED=false` turns
server-side rendering off. Without the SSR server the pages still render in the browser.

## Mail in development

`MAIL_MAILER=log` (the default in `.env`) writes every mail to the log instead of sending it:
`storage/logs/oriel.log`, or `storage/logs/mail.log` with `MAIL_LOG_CHANNEL=mail`. The email verification link and
the password reset link are in there. Set the `MAIL_*` variables in `.env` to send real mail.

## Where things are

| Path | What |
|---|---|
| `resources/js/pages/` | the pages: `Auth/Login`, `Auth/Register`, `Auth/ForgotPassword`, `Auth/ResetPassword`, `Auth/VerifyEmail`, `Auth/ConfirmPassword`, `Auth/TwoFactorChallenge`, `Dashboard`, `Settings/Profile`, `Settings/Password`, `Settings/TwoFactor`, `Settings/Appearance` |
| `resources/js/layouts/` | `AuthLayout` (the guest pages), `AppLayout` (the sidebar and the top bar), `SettingsLayout` (the settings tabs) |
| `resources/js/components/` | `Field`, `InputError`, `Status`, `TextLink`, `NavLink`, `SidebarNav`, `UserMenu`, `AppearanceSwitch`, `Icon`, `Brand`, `CopyButton`, `DeleteUser` |
| `resources/js/hooks/useAppearance.ts` | the Light / Dark / System setting (`resources/js/appearance.ts`, kept in the `appearance` cookie) |
| `resources/js/lib/two-factor.ts` | the two-factor page's requests for its QR code, setup key and recovery codes |
| `resources/js/app.tsx`, `resources/js/ssr.tsx` | the browser and server entries |
| `resources/views/app.tsx` | the root view every page is rendered into |
| `resources/css/app.css` | Tailwind and the Oriel theme |
| `app/Http/Controllers/` | the controllers that render the pages and handle the forms |
| `routes/web.ts`, `routes/auth.ts`, `routes/settings.ts` | the routes |

Page props are typed. `node oriel inertia:types` writes `resources/js/oriel/pages.d.ts` from the controllers, and
`PageProps<'Auth/Login'>` reads it; `node oriel route:types` writes the route table behind `route('dashboard')` and
`isCurrentRoute('dashboard')`. `pnpm typecheck` runs both, then `tsc`.

## Tests

`node oriel test` runs the suite, and `pnpm test:bun` runs the same suite on Bun:

    node oriel test
    pnpm test:bun
