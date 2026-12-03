# @orieljs/testing

Testing for Oriel: a fresh application for every test, HTTP requests against it, database helpers and fakes, as Laravel's testing helpers. Tests run on Vitest. In an app, import it from `@orieljs/framework/testing`; `@orieljs/testing` is also published on its own.

```bash
npm install @orieljs/framework
npm install -D vitest
```

```ts title="tests/Feature/Podcast.test.ts"
// @filename: tests/TestCase.ts
import { TestCase as BaseTestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach } from 'vitest'
export class TestCase extends BaseTestCase { static override hooks = { beforeEach, afterEach } }
// ---cut---
import { Queue } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { ProcessPodcast } from '../../app/Jobs/ProcessPodcast'
import { User } from '../../app/Models/User'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('creating a podcast queues its processing', async () => {
  const queue = Queue.fake()
  const user = await User.create({ name: 'Ada', email: 'ada@example.com', password: 'secret' })

  ;(await t.actingAs(user).post('/podcasts', { title: 'Episode 1' })).assertRedirect('/podcasts')
  queue.assertPushed(ProcessPodcast)
})
```

An app's tests extend `tests/TestCase.ts`: `TestCase.boot()` gives each test a new application, and `RefreshDatabase` gives it a migrated database and undoes its changes. `t.get()`, `t.post()` and the other request methods resolve to a `TestResponse`, with assertions such as `assertOk()`, `assertRedirect()`, `assertJson()` and `assertInertia()`. Imported from `@orieljs/framework`, `Mail.fake()`, `Queue.fake()`, `Bus.fake()`, `Event.fake()`, `Notification.fake()` and `Storage.fake()` swap the real services for fakes that record what the app does.

Documentation: https://orieljs.vercel.app/docs/testing

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
