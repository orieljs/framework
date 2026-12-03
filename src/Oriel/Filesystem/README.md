# @orieljs/filesystem

File storage for Oriel: the `Storage` facade over named disks, with a local driver and an S3 driver. It is Oriel's counterpart of Laravel's filesystem. Filesystem is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/filesystem` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/PodcastController.ts"
import { Storage, abort, back, request } from '@orieljs/framework'
import { Podcast } from '../../Models/Podcast'
import { Controller } from './Controller'

export class PodcastController extends Controller {
  async store() {
    const audio = request().file('audio') ?? abort(422)
    const path = await Storage.disk('public').putFile('podcasts', audio)
    await Podcast.create({ title: request().input('title', ''), audio_path: path })
    return back()
  }
}
```

`Storage.disk(name)` picks a disk from `config/filesystems.ts`; without it, `Storage` uses the default disk. A disk has `put()`, `get()`, `exists()`, `delete()`, `url()` (on a disk with a `url`, such as `public`), `temporaryUrl()` (not on local disks), `files()` and more. `node oriel storage:link` links `public/storage` to `storage/app/public`, the public disk's root. Imported from `@orieljs/framework`, `Storage.fake()` swaps a disk for one in memory in tests.

Documentation: https://orieljs.vercel.app/docs/storage

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
