# @orieljs/cookie

Cookies for Oriel: the cookie jar, queued cookies and cookie encryption. It follows Laravel's `Illuminate\Cookie`. Cookie is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/cookie` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/ThemeController.ts"
import { back, Cookie, cookie, request } from '@orieljs/framework'
import { Controller } from './Controller'

export class ThemeController extends Controller {
  update() {
    const theme = request().input('theme') === 'dark' ? 'dark' : 'light'
    Cookie.queue(cookie('theme', theme, 60 * 24 * 365))

    return back()
  }
}
```

`cookie(name, value, minutes)` makes a cookie and `Cookie.queue()` sends it with the response; `Cookie.get()` and `request().cookie()` read one. `EncryptCookies` encrypts cookies on the way out and decrypts them on the way in, and `AddQueuedCookiesToResponse` writes the queued ones.

Documentation: https://orieljs.vercel.app/docs/responses

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
