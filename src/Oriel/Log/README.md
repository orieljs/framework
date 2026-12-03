# @orieljs/log

Logging for Oriel: the `Log` facade over named channels, written with pino. It is Oriel's counterpart of Laravel's logger. Log is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/log` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Jobs/TranscodePodcast.ts"
import { Log, Queueable } from '@orieljs/framework'
import type { Podcast } from '../Models/Podcast'

export class TranscodePodcast extends Queueable {
  constructor(public podcast: Podcast) {
    super()
  }

  async handle(): Promise<void> {
    Log.withContext({ podcast: this.podcast.id })
    Log.info('Transcoding', { path: this.podcast.audio_path })
    if (!this.podcast.audio_path.endsWith('.mp3')) Log.channel('daily').warning('Not an MP3 file')
  }
}
```

`Log` has a method for each level, from `debug()` to `emergency()`, and `log(level, message)`. `Log.channel(name)` and `Log.stack(names)` pick channels from `config/logging.ts` (the drivers are `single`, `daily`, `stderr`, `stack` and `null`), and `Log.withContext()` adds context to the later entries of the current request or job. `logger(message)` logs at `debug`.

Documentation: https://orieljs.vercel.app/docs/logging

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
