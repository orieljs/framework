# @orieljs/encryption

Encryption for Oriel: the `Crypt` facade and the `encrypt()` and `decrypt()` helpers, with AES-256-GCM (the default cipher) keyed by `APP_KEY`. It is Oriel's counterpart of Laravel's encrypter. Encryption is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/encryption` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Support/apiTokens.ts"
import { Crypt } from '@orieljs/framework'

export function sealToken(token: string): string {
  return Crypt.encryptString(token)
}

export function openToken(payload: string): string {
  return Crypt.decryptString(payload)
}
```

`Crypt.encrypt()` and `Crypt.decrypt<T>()` serialize the value as JSON; `encryptString()` and `decryptString()` take a string as it is. A payload that was changed, or was encrypted with a key that is neither `APP_KEY` nor one of `APP_PREVIOUS_KEYS`, throws `DecryptError`. `node oriel key:generate` writes a new `APP_KEY` to `.env`.

Documentation: https://orieljs.vercel.app/docs/encryption

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
