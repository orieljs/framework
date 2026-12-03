# @orieljs/hashing

Password hashing for Oriel: the `Hash` facade, with the `bcrypt` (the default), `argon` (argon2i) and `argon2id` drivers. It is Oriel's counterpart of Laravel's hasher. Hashing is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/hashing` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Actions/changePassword.ts"
import { Hash } from '@orieljs/framework'
import type { User } from '../Models/User'

export async function changePassword(user: User, current: string, next: string): Promise<boolean> {
  if (!(await Hash.check(current, user.password))) return false
  user.password = await Hash.make(next)
  await user.save()
  return true
}
```

`Hash.make()` and `Hash.check()` are async. `Hash.needsRehash()` tells when a hash was made with older options, `Hash.info()` reads its algorithm, and `Hash.driver('argon2id')` picks a driver other than the one in `config/hashing.ts`. The async `bcrypt()` helper always hashes with bcrypt.

Documentation: https://orieljs.vercel.app/docs/hashing

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
