# @orieljs/config

The Oriel configuration repository: it loads `.env` into the environment, reads the files in `config/`, and serves the values by dot key. It follows Laravel's `Illuminate\Config`. Config is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/config` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="config/services.ts"
import { env } from '@orieljs/framework'

export default {
  mailgun: {
    domain: env('MAILGUN_DOMAIN'),
    secret: env('MAILGUN_SECRET'),
    endpoint: env('MAILGUN_ENDPOINT', 'api.mailgun.net'),
  },
}
```

`env(key, default)` reads an environment variable and turns `true`, `false`, `null` and `empty` into their values. Each file in `config/` becomes a key, so `config('services.mailgun.domain')` reads the value above. `Repository` holds them, with `get()`, `set()`, `has()` and `all()`; the `Config` facade reaches it and adds Laravel 12's typed getters (`Config.string()`, `Config.integer()`, `Config.boolean()` and others), which throw when the value has another type.

Documentation: https://orieljs.vercel.app/docs/configuration

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
