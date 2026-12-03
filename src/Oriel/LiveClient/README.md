# @orieljs/live-client

The browser runtime for Oriel Live components: the `o:` directives, DOM morphing with morphdom, file uploads and `o:navigate`. It is under 15 KB gzipped, morphdom included.

```bash
npm install @orieljs/live-client
```

```ts title="resources/js/app.ts"
import { Live } from '@orieljs/live-client'

Live.start()
```

`Live.start()` initializes every component on the page and listens for directives. The `Live` object also offers `stop()`, `find()`, `first()`, `all()`, `getByName()`, `dispatch()`, `dispatchTo()`, `on()`, `navigate()` and `settled()`; `navigate()` and `settled()` return promises.

A component (from `find(id)`, `first()`, …) has `get()`, `set()`, `call()` and `commit()` (`set()`, `call()` and `commit()` return promises), and the `upload()` family for `WithFileUploads` components: `upload(name, file, finish?, error?, progress?, cancel?)`, `uploadMultiple()`, `removeUpload()` and `cancelUpload()`, as Livewire's `$wire.upload()`. A file input with `o:model` uploads the picked files at once and reports with events that bubble from the input: `live-upload-start`, `live-upload-progress` (`detail.progress`, 0 to 100), `live-upload-finish`, `live-upload-error` and `live-upload-cancel`.

The components themselves are written on the server with `@orieljs/live`, which is part of `@orieljs/framework`.

Known limitations:

- Loaded through Vite only: there is no script tag the server injects.

Documentation: https://orieljs.vercel.app/docs/live

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
