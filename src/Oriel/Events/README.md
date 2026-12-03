# @orieljs/events

Events for Oriel: class events, listener classes found in `app/Listeners`, and queued listeners. It is Oriel's counterpart of Laravel's event dispatcher. Events is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/events` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Listeners/LogPublishedPost.ts"
// @filename: app/Events/PostPublished.ts
import type { Post } from '../Models/Post'
export class PostPublished {
  constructor(public post: Post) {}
}
// ---cut---
import { Log } from '@orieljs/framework'
import type { ShouldQueue } from '@orieljs/framework/contracts'
import { PostPublished } from '../Events/PostPublished'

export class LogPublishedPost implements ShouldQueue {
  static listensTo = PostPublished
  readonly shouldQueue = true

  async handle(event: PostPublished): Promise<void> {
    Log.info('Post published', { id: event.post.id })
  }
}
```

Dispatch an event with `event(new PostPublished(post))` or `Event.dispatch()`. Listeners in `app/Listeners` are registered by their `static listensTo`, and `readonly shouldQueue = true` runs a listener on the queue worker; `Event.listen()` registers one by hand, and, imported from `@orieljs/framework`, `Event.fake()` records events in tests.

Documentation: https://orieljs.vercel.app/docs/events

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
