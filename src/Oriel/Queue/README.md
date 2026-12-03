# @orieljs/queue

Queues for Oriel: run slow work, such as sending mail or processing a file, in a worker process instead of during the request, as Laravel's queues. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/queue` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Jobs/ProcessPodcast.ts"
import { Log, Queueable } from '@orieljs/framework'
import type { Podcast } from '../Models/Podcast'

export class ProcessPodcast extends Queueable {
  tries = 3
  backoff = [10, 60]

  constructor(public podcast: Podcast) {
    super()
  }

  async handle(): Promise<void> {
    Log.info('Processing a podcast', { file: this.podcast.audio_path })
  }
}
```

Dispatch a job with `await ProcessPodcast.dispatch(podcast)`, adding `delay()`, `onQueue()` or `onConnection()`, and run `node oriel queue:work` to process it. Connections use the `sync`, `database`, `redis` or `null` driver (`config/queue.ts`), and the `Queue` facade pushes jobs directly. Failed jobs are stored for `queue:failed` and `queue:retry`, and `WithoutOverlapping` is a job middleware.

Documentation: https://orieljs.vercel.app/docs/queues

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
