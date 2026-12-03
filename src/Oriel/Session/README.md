# @orieljs/session

Sessions for Oriel: data kept for a user between requests, flash data for the next request only, and CSRF protection, as Laravel's sessions. Routes in the `web` middleware group have a session. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/session` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/ThemeController.ts"
import { redirect, request, session } from '@orieljs/framework'
import { Controller } from './Controller'

export class ThemeController extends Controller {
  update() {
    session().put('theme', request().input('theme', 'system'))

    return redirect().back().with('status', 'Theme saved.')
  }
}
```

`session()` returns the current session (`get()`, `put()`, `push()`, `forget()`, `flash()`, the async `regenerate()`, …) and `session('theme', 'light')` reads one value. `old()` reads the input flashed by the previous request, `errors()` its validation errors, and `csrfToken()` the token the `VerifyCsrfToken` middleware checks. The drivers are `file`, `cookie`, `database`, `redis` and `array`.

Documentation: https://orieljs.vercel.app/docs/session

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
