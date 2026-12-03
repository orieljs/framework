# @orieljs/notifications

Notifications for Oriel: short messages to your users by mail or stored in the database, as Laravel's notifications. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/notifications` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Notifications/PostPublished.ts"
import { MailMessage, Notification, url } from '@orieljs/framework'
import type { Post } from '../Models/Post'

export class PostPublished extends Notification {
  constructor(public post: Post) {
    super()
  }

  via(): string[] {
    return ['mail']
  }

  toMail(): MailMessage {
    return new MailMessage().line(`"${this.post.title}" is published.`).action('View post', url(`/posts/${this.post.slug}`))
  }
}
```

`via()` names the channels (`mail`, `database`), and `toMail()` or `toDatabase()` builds the message for each. Send it with `await user.notify(new PostPublished(post))` (models get `notify()` from the `Notifiable` mixin), to several users with `await Notification.send(users, notification)`, or to an address with `await Notification.route('mail', address).notify(notification)`. A mail's links need full URLs: `url()` makes one from a path. A notification with `readonly shouldQueue = true` is sent by the queue worker.

Documentation: https://orieljs.vercel.app/docs/notifications

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
