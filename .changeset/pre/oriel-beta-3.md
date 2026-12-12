---
"@orieljs/framework": patch
---

Requests are served on Node's own objects instead of web ones. On the same machine, one process answers 76% more plain text requests than beta.2 and 23% more of a page of 20 database rows, and a server on every core about twice as much plain text. Middleware and routes keep working as they are written, with a few exceptions the upgrade guide lists.

**New**

- `HttpResponse`, Oriel's own response: every member of a web `Response`, headers that can always be changed, and `toWeb()` for a library that needs the real one.
- `Cache.touch(key, seconds)` gives a key a new expiry and leaves its value alone, on every cache store.

**Changed**

- `next()`, `response()`, `redirect().toResponse()`, `JsonResource.toResponse()`, `ExceptionHandler.render()` and `Router.dispatch()` give an `HttpResponse`, so `instanceof Response` is false on them. A middleware or a route may still return a web `Response`.
- A response is changed in place as it goes out, so one kept in a variable and returned for a second request is refused with a 500.
- Header values and a response's `statusText` are checked when they're set.
- A text response with no `Content-Type` is `text/plain;charset=UTF-8` on Node too.
- A custom cache store needs `touch(key, seconds)`.
- A new app's Tailwind is 4.3.5, and the Solid kit's `solid-js` 1.9.20.

**Fixed**

- A header a server can't send, and a file that can't be opened, are a logged 500 instead of a cut connection.
- A rate limit whose count vanished in the middle of its window (expired or cleared at that moment) ends with the window; its new count had no expiry. An attempt taken back after its window ended no longer lets extra attempts through later.
- The `file` cache store keeps a value whose number of seconds isn't a whole number of milliseconds; it read as missing.

**Upgrading**

Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.2 to 0.1.0-beta.3.
