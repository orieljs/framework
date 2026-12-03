# @orieljs/bus

The Oriel command bus: it dispatches jobs to a queue or runs them now, with chains, batches and unique jobs. It follows Laravel's `Illuminate\Bus`. Bus is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/bus` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/PodcastController.ts"
import { redirect } from '@orieljs/framework'
import { ProcessPodcast } from '../../Jobs/ProcessPodcast'
import { Podcast } from '../../Models/Podcast'
import { Controller } from './Controller'

export class PodcastController extends Controller {
  async store() {
    const podcast = await Podcast.create({ title: 'Episode 1', audio_path: 'podcasts/1.mp3' })

    await ProcessPodcast.dispatch(podcast).onQueue('podcasts').delay(60)

    return redirect().back()
  }
}
```

A job extends `Queueable` and has a `handle()` method. `dispatch()` queues it, `dispatchSync()` runs it now, and `Bus.chain()` and `Bus.batch()` run several jobs in order or together.

Documentation: https://orieljs.vercel.app/docs/queues

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
