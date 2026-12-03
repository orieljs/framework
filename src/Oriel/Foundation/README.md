# @orieljs/foundation

The Oriel application: the container every app runs in, service providers, the boot lifecycle, request handling and the Vite tags. It is Oriel's counterpart of Laravel's foundation. Foundation is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`, whose `Application.configure()` also registers the framework's providers; `@orieljs/foundation` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
import providers from './providers'

export function createApplication(): Promise<Application> {
  return Application.configure({ basePath: dirname(import.meta.dirname) })
    .withRouting({ web: 'routes/web.ts', console: 'routes/console.ts', health: '/up' })
    .withMiddleware((middleware) => middleware.redirectGuestsTo('/login'))
    .withProviders(providers)
    .create()
}
```

`Application.configure()` returns an `ApplicationBuilder`, whose `withRouting()`, `withMiddleware()`, `withExceptions()`, `withProviders()`, `booting()` and `booted()` set up the app, and `create()` loads `.env` and `config/` and registers the providers. `await app.boot()` boots the providers once, and `await app.handle(request)` boots the app and turns a web `Request` into a `Response`. `vite()` writes the script and style tags for Vite's entry points.

Documentation: https://orieljs.vercel.app/docs/lifecycle

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
