# Two-factor login

Ask for a second factor after the password: a 6-digit code sent by email, or one from an authenticator app, with
one-time recovery codes for when the phone or the mailbox is gone.

## Introduction

With two-factor login on, a correct password no longer signs the user in. It starts a pending login, kept in the
session, and your app shows a page that asks for the code. Only the right code (or a recovery code) completes the
login. This is Laravel Fortify's two-factor login, with an emailed code as well.

Each user has a method:

- **Email**, the default: a code is mailed to the user when their password is accepted. It needs no setup, so every
  user has it from the start.
- **Authenticator app**: the user scans a QR code with an app such as Google Authenticator or 1Password and confirms
  it with one code; from then on, the app's code is asked for.

The browser [starter kits](starter-kits.md#two-factor-authentication) have it: Settings → Two-factor, behind a
password confirmation, sets up an authenticator app and shows its recovery codes, and logging in then asks for the
app's code. They set `methods: ['app']`, so a user who hasn't set up an app signs in with the password alone. The API
kit and the skeleton don't have it: add the routes and pages your app needs, as below.

## Turning it on

Add the four columns two-factor login keeps on `users`, then turn it on in `config/auth.ts`:

```sh
node oriel two-factor:install
node oriel migrate
```

```ts title="config/auth.ts"
import { User } from '../app/Models/User'
// ---cut---
export default {
  defaults: { guard: 'web', passwords: 'users' },
  guards: { web: { driver: 'session', provider: 'users' } },
  providers: { users: { driver: 'eloquent', model: User } },
  two_factor: { enabled: true },
}
```

`two_factor` takes these settings, each with its default:

| Setting | Default | |
| --- | --- | --- |
| `enabled` | `false` | Ask for a second factor after the password |
| `methods` | `['email', 'app']` | The methods users may use (see below) |
| `default` | `'email'` | The method a user has until they set up another |
| `code_ttl` | `600` | Seconds an emailed code works |
| `pending_ttl` | `600` | Seconds a pending login waits for its code |
| `max_attempts` | `5` | Wrong codes a pending login allows; then the user signs in again |
| `resend_after` | `30` | Seconds before another email code may be sent |
| `window` | `1` | Authenticator steps (30 seconds each) of clock drift accepted either way |
| `recovery_codes` | `8` | How many recovery codes a user gets |
| `issuer` | `app.name` | The name authenticator apps show |

A user is asked only by a method open to them: email, or an app they have set up. With `methods: ['app']`, a user who
hasn't set up an app has no method open, so their password alone signs them in, as in Fortify, where two-factor is each
user's choice. Keep `'email'` in `methods` to ask every user for a second factor.

The secret and the recovery codes are encrypted with your app key. Emailed codes (kept hashed), the pending login and
the count of wrong codes are in the cache, so every process that answers the app must share it: `database` or `redis`
(as on Vercel), or `file` for the processes of one machine. With `array`, or `file` on several servers, a code sent to
another process finds no pending login, and the user signs in again.

## Signing in

Your login controller calls `TwoFactor.attempt()` instead of `Auth.attempt()`. It has three outcomes: `'authenticated'`
(the user is signed in: two-factor is off, or not asked of this user), `'challenge'` (the password was right and the
code is asked for), and `false` (wrong credentials):

```ts title="app/Http/Controllers/LoginController.ts"
import { back, redirect, request, TwoFactor } from '@orieljs/framework'
import { Controller } from './Controller'

export class LoginController extends Controller {
  async authenticate() {
    const credentials = await request().validate({ email: 'required|email', password: 'required' })

    const result = await TwoFactor.attempt(credentials, request().boolean('remember'))
    if (result === 'challenge') return redirect('/two-factor-challenge')
    if (result === 'authenticated') {
      await request().session().regenerate()
      return redirect().intended('dashboard')
    }

    return back().withErrors({ email: 'The provided credentials do not match our records.' }).withInput(request().only('email'))
  }
}
```

## The challenge page

The challenge page's routes take the `two-factor.challenge` middleware: only a login waiting for its code reaches them.
Anyone else is sent to log in (a JSON request gets 401), and the page they asked for before logging in stays the one
they land on.

```ts title="routes/web.ts"
import { back, redirect, request, Route, TwoFactor, view } from '@orieljs/framework'

Route.middleware('two-factor.challenge').group(() => {
  Route.get('/two-factor-challenge', async () => view('auth.two-factor', { challenge: await TwoFactor.challenge() }))

  Route.post('/two-factor-challenge', async () => {
    if (await TwoFactor.verify(String(request().input('code', '')))) {
      await request().session().regenerate()
      return redirect().intended('dashboard')
    }
    return back().withErrors({ code: 'That code is not right.' })
  }).middleware('throttle:5,1')

  Route.post('/two-factor-challenge/email', async () => {
    await TwoFactor.useMethod('email')
    return back()
  }).middleware('throttle:6,1')

  Route.post('/two-factor-challenge/resend', async () => {
    return back().with('status', (await TwoFactor.resend()) ? 'We sent you a new code.' : 'Wait a moment before asking again.')
  })
})
```

`TwoFactor.challenge()` gives the page what to say: the method asked for, the other methods the user has (`methods`),
and where an emailed code went, masked (`a***@example.com`). `verify()` takes the 6-digit code for that method, or a
recovery code, read leniently: spaces, dashes and capitals don't matter. A code works once; five wrong codes end the
pending login, and the user signs in again. `useMethod('email')` asks by email and mails a code unless one went out in
the last `resend_after` seconds (that one still works); `resend()` sends another once they have passed.

The emailed code is the `TwoFactorCode` notification, sent with your mailer, so on Vercel your app needs a mail service
over SMTP. `TwoFactorCode.toMailUsing()` lets you write the mail yourself:

```ts title="app/Providers/AppServiceProvider.ts"
import { MailMessage, TwoFactorCode } from '@orieljs/framework'
// ---cut---
TwoFactorCode.toMailUsing((_user, code, minutes) =>
  new MailMessage().subject('Your sign-in code').line(`Your code is ${code}.`).line(`It works for ${minutes} minutes.`),
)
```

## Setting up an authenticator app

On an account page, a signed-in user sets up their app in two steps: show the QR code, then confirm with a code from
the app. Until it is confirmed, the app doesn't count, and the user is still asked by email:

```ts title="routes/web.ts"
import { back, request, Route, TwoFactor, view } from '@orieljs/framework'
import type { User } from '../app/Models/User'
// ---cut---
Route.middleware('auth').group(() => {
  Route.post('/account/two-factor/app', async () => {
    const user = (await request().user<User>())!
    // A form sent again after the app is set up: enableApp() would refuse.
    if (TwoFactor.hasApp(user)) return back().with('status', 'Your app is set up already.')
    const { svg, secret } = await TwoFactor.enableApp(user)
    return view('account.two-factor-app', { svg, secret })
  })

  Route.post('/account/two-factor/app/confirm', async () => {
    const confirmed = await TwoFactor.confirmApp((await request().user<User>())!, String(request().input('code', '')))
    return confirmed ? back().with('status', 'Your app is set up.') : back().withErrors({ code: 'That code is not right.' })
  })
})
```

`enableApp()` returns the secret (for typing in by hand), its `otpauth://` URL and the QR code as an SVG image.
`confirmApp()` makes the app the user's method and gives them new recovery codes (any they had stop working), and the
code that confirmed it can't also complete a login. `disableApp()` removes the app and its recovery codes, and
`setMethod()` lets a user who has both choose which is asked for.

`TwoFactor.hasApp(user)` says whether the user's app works, so a page can offer to set one up or to remove it. `enableApp()`
on a working app throws `TwoFactorAppAlreadyEnabledError`, since a new secret would silently stop the old app's codes: call
`disableApp(user)` first. Before the app is confirmed, calling `enableApp()` again just replaces the secret.

`TwoFactor.appSetup(user)` gives the same secret, URL and QR code again while the app waits for its code, so the page
can show them after a reload or a wrong code without a new secret. It is `undefined` before `enableApp()` and once the
app is confirmed.

In a test, `totpCode(secret, Date.now())` from `@orieljs/framework` gives the code the app would show.

## Recovery codes

`TwoFactor.recoveryCodes(user)` returns the user's codes, making them on first ask; show them once and ask the user to
keep them somewhere safe. Each works once, in place of a code. `regenerateRecoveryCodes(user)` makes new ones, and the
old ones stop working. `storedRecoveryCodes(user)` only reads them (`[]` when there are none), for a page or a `GET`
route that shows them and mustn't make new ones the user never sees.

## Choosing who is asked

By default every user is asked for a second factor once two-factor is on. `requireWhen()` narrows it, for instance to
admins:

```ts title="app/Providers/AppServiceProvider.ts"
import { TwoFactor } from '@orieljs/framework'
import type { User } from '../Models/User'
// ---cut---
TwoFactor.requireWhen((user) => (user as User).getAttribute('is_admin') === true)
```

## Adding two-factor to an app made before alpha.16

An app made from a starter kit owns its copy of the kit's code, so upgrading Oriel adds no pages, and nobody is asked
for a code. To add what a new kit app has:

1. Add the columns: `node oriel two-factor:install`, then `node oriel migrate`.
2. Turn it on for the authenticator app only: `two_factor: { enabled: true, methods: ['app'] }` in `config/auth.ts`.
   Not email: `TwoFactor`'s default method is email, which every user has from the start, so with it every user would
   be asked for a mailed code at their next login.
3. Hide the secret and the codes: `User`'s `hidden` gains `two_factor_secret` and `two_factor_recovery_codes`, and its
   `casts` `two_factor_confirmed_at: 'datetime'`. Run `node oriel model:types` again.
4. Ask for the code at login: `TwoFactor.attempt()` instead of `Auth.attempt()`, as in [Signing in](#signing-in). In
   an Inertia kit that is `LoginRequest.authenticate()`, and `AuthenticatedSessionController.store()` redirects a
   `'challenge'` to `two-factor.login`; in the Live kit, the `Login` component's `login()` does both. At a
   `'challenge'`, put the email in the session as `login.email`: the `two-factor` rate limiter counts codes by it,
   and by the IP address without it.
5. Copy the rest from a new app of the same stack (`npm create @orieljs@latest`):
   - **Inertia kits:** `ConfirmablePasswordController` and `TwoFactorChallengeController` (in
     `app/Http/Controllers/Auth`), `Settings/TwoFactorController`, their routes in `routes/auth.ts` (with the
     `two-factor` rate limiter) and the two-factor group in `routes/settings.ts`, with its three JSON routes, the pages
     `Auth/ConfirmPassword`, `Auth/TwoFactorChallenge` and `Settings/TwoFactor`, `resources/js/lib/two-factor.ts`, the
     logout listener in `resources/js/app.*` that calls `router.clearHistory()`, and the Two-factor tab in
     `SettingsLayout` and the sidebar.
   - **Live kit:** the `ConfirmPassword`, `TwoFactorChallenge` and `Settings/TwoFactor` components, `app/Support/throttle.ts`,
     their routes, the tab in `components/settings/layout.tsx` and the sidebar, the Copy button's lines and the
     `pagehide` listener in `resources/js/app.ts`, and the `inputmode` prop of `resources/views/components/field.tsx`.
   - **Both:** the two-factor styles at the end of `resources/css/app.css`, `tests/TwoFactor.ts` and the two-factor
     tests, and the kit's route names in `KIT_ROUTES` (`app/Support/GettingStarted.ts`), so the dashboard's "Add your
     first page" doesn't count them.

## Events

`TwoFactorChallenged` (the code was asked for), `TwoFactorFailed` (a wrong code), `TwoFactorAuthenticated` (the user is
signed in), `RecoveryCodeUsed`, `TwoFactorAppEnabled` and `TwoFactorAppDisabled`, each with the user. The password step
fires `Attempting` and `Failed`, as `Auth.attempt()` does, and the login fires `Login`.
