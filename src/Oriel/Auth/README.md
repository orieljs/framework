# @orieljs/auth

Authentication and authorization for Oriel: session and token guards, the user provider, gates and policies, password resets and email verification. It follows Laravel's `Illuminate\Auth`. Auth is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/auth` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/LoginController.ts"
import { Auth, back, redirect, request } from '@orieljs/framework'
import { Controller } from './Controller'

export class LoginController extends Controller {
  async store() {
    if (await Auth.attempt(request().only('email', 'password'))) {
      return redirect().intended('/dashboard')
    }

    return back().withErrors({ email: 'These credentials do not match our records.' })
  }
}
```

`Auth` (and `auth()`) offers `attempt()`, `login()`, `logout()`, the async `user()` and `check()`, and `guard()`; the `auth`, `guest`, `verified` and `can` middleware guard routes. `Gate.define()` and the policies in `app/Policies` decide abilities, and `await this.authorize('update', post)` in a controller throws an `AuthorizationError` when the user may not.

Documentation: https://orieljs.vercel.app/docs/authentication

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
