---
"@orieljs/framework": patch
---

A new app gets vite 8.4.1 and vitest 5.1.2, and one made from the Angular kit `@angular/build` 21.2.32: the versions beta.1 pinned have advisories for the development server and the test runner. And on MySQL, the database cache store no longer fails when many requests count one new key at once.

**Fixed**

- On MySQL, the `database` cache store's `increment()`, which the rate limiter and two-factor's attempt counts use, no longer throws a deadlock when many requests count a new key at once: its transaction runs again up to five times instead of once.

**Changed**

- A new app's `vite` is 8.4.1 and its `vitest` 5.1.2 (were 8.3.1 and 5.0.1); the Angular kit's `@angular/build` is 21.2.32 (its own vite 7.3.8, was 7.3.6). A new app's full `npm audit`, development dependencies included, finds nothing.

**Upgrading**

Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.1 to 0.1.0-beta.2.
