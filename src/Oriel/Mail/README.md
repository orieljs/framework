# @orieljs/mail

Mail for Oriel: mailables with an envelope and TSX views, the `Mail` facade, queued mail, and SMTP, log, array and failover transports. It is Oriel's counterpart of Laravel's mailer. Mail is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/mail` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Mail/PostPublished.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'
import type { Post } from '../Models/Post'

export class PostPublished extends Mailable {
  constructor(public post: Post) {
    super()
  }

  override async envelope(): Promise<Envelope> {
    return { subject: `Published: ${this.post.title}` }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.post-published', with: { post: this.post } }
  }
}
```

Send it with `await Mail.to(user).send(new PostPublished(post))`, or with `queue()` or `later(seconds, mailable)` in place of `send()` to send it from the queue worker; `Mail.mailer(name)` picks a mailer from `config/mail.ts`. `node oriel make:mail PostPublished` writes the mailable, with `readonly shouldQueue = true` so `send()` queues it, and its TSX view, `resources/views/mail/post-published.tsx`. Imported from `@orieljs/framework`, `Mail.fake()` records mail in tests.

Documentation: https://orieljs.vercel.app/docs/mail

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
