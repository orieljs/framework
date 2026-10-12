---
"@orieljs/framework": minor
---

Fixes from building the blog: a malformed UUID is a 404, queued models keep their relations, `chaperone()`, route constraints, time travel in tests, one `Collection` and typed facades in the published types, `Mail.sendNow()`, `queue:listen`, and console commands keep their log lines; Live asks before an action with `o:confirm`; the starter kits are redesigned, in light and dark.

**Breaking changes**

- **`make:command` names the class as given**, as Laravel's: `make:command SendEmails` writes `SendEmails` (no `Command` suffix), and the default signature is `app:` plus the kebab-cased class name, so `make:command ImportFeedCommand` gets `app:import-feed-command`. Existing command files are left alone; for alpha.5's name and signature, run `make:command SendEmailsCommand --command=app:send-emails` (what `make:command SendEmails` wrote before).
- **`request().string()` returns a `Stringable`**, as Laravel's; use `.toString()` (or a template literal) where a plain string is needed. `request().str()` is its short name. `request()` is typed as the concrete `IncomingRequest`.
- **`Str.slug()` transliterates to ASCII** as Laravel's does (`Straße` → `strasse`, `Ελληνικά` → `ellinika`, `@` → `at`), drops punctuation (`foo.bar` → `foobar`, was `foo-bar`) and takes Laravel's `language` and `dictionary` arguments. Titles with such characters slug differently from alpha.5, so code that re-slugs on update changes those URLs.
- **The default session cookie name and cache prefix change for some app names.** New apps' `config/session.ts` and `config/cache.ts` build them with `Str.slug(APP_NAME, '_')`, so an app name with punctuation or non-ASCII letters gets a new value ("Joe's Blog": `joe_s_blog_session` becomes `joes_blog_session`). On upgrade every user is logged out once and the old cache keys are left behind, unless you first pin `SESSION_COOKIE` and `CACHE_PREFIX` to the old values in `.env`.
- **A notification's queued mailable is sent by the notification's job.** A `ShouldQueue` mailable returned from `toMail()` is no longer queued a second time; under `Mail.fake()` it is recorded as sent, not queued, so a test that used `Mail.assertQueued()` for it now uses `Mail.assertSent()`.
- **`MailManager.sendNow()` takes the mailable only** (it is now `Mail.sendNow()`); the queued job's own delivery goes through the internal `QueuedMailSender` token.
- **Types:** `QueueCommandContext.app` needs `basePath()` too (for code that runs the queue commands itself). The `Mailer` and `PendingMail` contracts gain `sendNow()`, and `ScheduledEvent` gains `command`, `preventsOverlapping`, `expiresAt`, `getSummaryForDisplay()` and `mutexName()`, so an app's own implementation or test double of these contracts must add them. A paginator's `through()` returns the paginator of the callback's result type instead of `this`, so code that kept the old item type after `through()` no longer type-checks.

**Changed**

- `queue:work --memory` defaults to 512 (MB of V8 heap in use) instead of 128: a Node app on tsx holds about 115 MB at idle, so the worker stopped with exit code 12 after its first job.
- `DatabaseNotification` uses `HasUuids`: one created through the model without an id gets a version 7 UUID (the database channel still writes its own).
- `ScheduledEventImpl.getSummary()` falls back to the command, then `'Closure'` (was `'(closure)'`).
- The kits' stylesheet: `text-body` is now a colour utility (the body text colour), not a font size; `.btn-secondary` and `.input` look different. This matters only for an app that copies the new stylesheet onto its alpha.5 pages; the old class names stay, and `--text-subheading` and `--container-page` keep their values.

**New**

- **Queue and console:** `queue:listen` runs every job in a fresh `queue:work --once` process, so code changes apply without a restart; `--stop-when-empty` ends it once the queue holds no jobs (delayed and reserved jobs count). A scheduled event's `command`, `preventsOverlapping`, `expiresAt`, `mutexName()` and `getSummaryForDisplay()`, and `schedule:clear-cache`. `LogManager.flush()` and `PinoLogger.flush()`.
- **Mail:** `Mail.sendNow()`, `Mail.mailer(name).sendNow()` and `Mail.to(…).sendNow()` send at once, even a `ShouldQueue` mailable.
- **Models:** `HasUuids` and `HasUlids`; `chaperone()` (and `inverse()`) on `hasMany`, `hasOne`, `morphMany` and `morphOne`, so each child has its parent without a query; `toArray()` stops at a cycle. `migrate:fresh` and `migrate:refresh` write the model types, as `migrate` does.
- **Routes:** `whereUuid()`, `whereUlid()`, `whereNumber()`, `whereAlpha()`, `whereAlphaNumeric()` and `whereIn()` (an empty list throws `Routing requirement for "<name>" cannot be empty.`).
- **Strings:** `Str.uuid7()`, `Str.ulid()`, `Str.isUuid()`, `Str.isUlid()`, `Str.ascii()`, `Str.of()` and `Stringable`. `Str.uuid7()` and `Str.ulid()` throw a `TypeError` for an invalid date or one outside 1970-01-01 to 10889-08-02.
- **Tests:** `travelTo()`, `travel(n).minutes()` (and Laravel's other units), `travelBack()`, `freezeTime()` and `freezeSecond()`, on the test case and as functions from `@orieljs/framework/testing`; `Event.fake().assertListening(event, listener)`; `make:listener --queued`.
- **Live:** `o:confirm="Delete this tag?"` asks with the browser's dialog before an action runs, as Livewire's `wire:confirm`; `o:confirm-prompt="Type DELETE to confirm|DELETE"` (`o:confirm.prompt` in plain HTML) runs it only when the exact text is typed. `o:announce` on a status region announces a message again when an action brings the same one. `this.$action(this.save, id)` writes an `o:` action typed against the method. `assertSeeText()` and `assertDontSeeText()` on `Live.test()`.
- **Starter kits:** light and dark themes and Settings → Appearance (Light, Dark, System); the choice is a cookie the server reads, so pages render in the right theme from the first paint, new apps start on System, and a choice made in another tab follows. Guest pages are a glass card on a night sky (a lavender dawn in light); signed-in pages have a sidebar and a top bar with the theme switch and a user menu (Log out moved there); Settings has Profile, Password and Appearance tabs. In the local environment the dashboard shows Getting started and the app's details. The welcome page is redesigned and shows the app's Oriel version, runtime and environment. The login page says "New here? Create an account" and the register page "Already registered? Log in". The Live kit asks before deleting an account and announces a repeated "Saved". (New apps only: existing apps own their pages.)

**Fixed**

- A console command that logs and then exits keeps its log lines: `runConsoleAndExit()` writes out and closes the log files first. Such a command no longer exits with code 1 on Bun, and pino's "sonic boom is not ready yet" is gone.
- A queued model comes back with the relations it had loaded, from the connection it was read from, as Laravel's `SerializesModels`.
- A malformed UUID or ULID is a 404 without a database query, in route model binding and in `find()`/`findMany()`/`findOrFail()` on `HasUuids`/`HasUlids` models and database notifications (on Postgres it was a 500).
- The published types have one `Collection`, the one queries return, and type `Mail`, `Queue`, `Bus`, `Event` and `Storage` as their managers.
- `LinkProps.preserveScroll` and `preserveState` take Inertia's options (a boolean, `'errors'` or a function of the page); Angular's `oLink` passes a function on instead of turning it into `true`.
