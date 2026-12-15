---
"@orieljs/framework": patch
---

A fix release: an `oriel` command or a stopped server always ends on Node 24 and later. Nothing has to change in an app.

**Fixed**

- An `oriel` command, or a server that was told to stop, could finish its work and then never end, rarely, on Node 24 and later ([nodejs/node#67596](https://github.com/nodejs/node/issues/67596)). Exit codes are the same.

**Upgrading**

Follow the [upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.4.
