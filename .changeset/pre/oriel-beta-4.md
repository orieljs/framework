---
"@orieljs/framework": patch
---

A fix release: the file cache's locks hold after a crash, and a redirect's response has its exact type. Nothing has to change in an app.

**Changed**

- A redirect's `toResponse()` is typed as the `HttpResponse` it gives, and the request is optional.

**Fixed**

- On the `file` cache store, a lock left by a process that crashed could go to two waiting processes at once, so a count was lost or two `add()` calls both succeeded. It now has one holder, however many are waiting.

**Upgrading**

Follow the [upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.3.
