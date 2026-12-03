# Oriel with Live

A new [Oriel](https://orieljs.vercel.app) application from the Live starter kit: registration, login, email
verification, password reset, a dashboard and profile, password, two-factor and appearance settings, in light and dark. The pages
are Live components (Oriel's Livewire): TSX classes rendered on the server, kept interactive in the browser by
[`@orieljs/live-client`](https://www.npmjs.com/package/@orieljs/live-client), and styled with Tailwind CSS and the
Oriel theme.

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` installs, sets the key, migrates and builds for you; from a
clone, run:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    pnpm build
    node oriel serve

Then open http://localhost:8000. With Bun, use `bun oriel` instead of `node oriel`.

While you work on the pages, run Vite's dev server next to `node oriel serve --watch` instead of `pnpm build`:

    pnpm dev

## Mail in development

`MAIL_MAILER=log` (the default in `.env`) writes every mail to the log instead of sending it:
`storage/logs/oriel.log`, or `storage/logs/mail.log` with `MAIL_LOG_CHANNEL=mail`. The email verification link and
the password reset link are in there. Set the `MAIL_*` variables in `.env` to send real mail.

## Where things are

| Path | What |
|---|---|
| `app/Live/Auth/` | the auth pages: for guests `Login`, `Register`, `ForgotPassword`, `ResetPassword` and `TwoFactorChallenge`; for signed-in users `VerifyEmail` and `ConfirmPassword` |
| `app/Live/Settings/` | `Profile` (with `DeleteUserForm` embedded), `Password` and `TwoFactor` |
| `app/Live/Actions/Logout.tsx` | the user menu's Log out button, and the logout the other pages share |
| `resources/views/dashboard.tsx`, `resources/views/settings/appearance.tsx` | the dashboard and Settings → Appearance, plain views |
| `resources/views/components/layouts/` | `app` (the sidebar and the top bar) and `auth` (the guest pages), the documents pages render into |
| `resources/views/components/` | `auth-page`, `settings/layout`, `field`, `status`, `nav-link`, `text-link`, `sidebar-nav`, `user-menu`, `appearance-switch`, `icon`, `brand`, `copy-button` |
| `resources/js/app.ts` | starts the Live runtime in the browser, with the Light / Dark / System switch, the menus and the dashboard's copy buttons and tick |
| `resources/css/app.css` | Tailwind and the Oriel theme |
| `routes/web.ts`, `routes/auth.ts`, `routes/settings.ts` | the routes: a Live page's route names its component; the dashboard and Settings → Appearance are `Route.view` routes to plain views |

A component's public fields are its state and its public methods are the actions the browser can call
(`o:submit="login"`); `o:model` binds an input to a field. Helpers that the browser must not call are `#private`. Every
update runs behind the page route's `auth`, `verified`, `guest`, `can` or `password.confirm` middleware again, so a
signed-out tab can't run an action. TypeScript `private` and `protected` don't hide a method from the browser (only
`#private` does), a field the browser must not set goes in `static locked` (as `ResetPassword`'s `token`), and every
update runs the page route's `can` middleware again too.

## Tests

`node oriel test` runs the suite, and `pnpm test:bun` runs the same suite on Bun:

    node oriel test
    pnpm test:bun

The component tests drive the components as the browser does, with `Live.test(Login)`, `set()`, `call()` and
`t.actingAs(user)`.
