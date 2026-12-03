# @orieljs/contracts

The interfaces and container tokens shared by every Oriel component, like Laravel's `Illuminate\Contracts`. A contract the container resolves is an interface and a token of the same name, so one import types a value and resolves it. In an app, import them from `@orieljs/framework/contracts`; `@orieljs/contracts` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Actions/changePassword.ts"
import { inject } from '@orieljs/framework'
import { Hasher } from '@orieljs/framework/contracts'
import type { User } from '../Models/User'

export async function changePassword(user: User, password: string): Promise<void> {
  user.password = await inject(Hasher).make(password)
  await user.save()
}
```

`inject(Hasher)` resolves whatever the app bound to the `Hasher` token, so code that depends on a contract doesn't depend on its implementation. A component binds its implementations in its service provider, and an app can bind its own with `this.app.singleton(Hasher, …)`.

Documentation: https://orieljs.vercel.app/docs/container

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
