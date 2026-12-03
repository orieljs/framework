# @orieljs/pipeline

Pipelines for Oriel: send a value through a list of steps, each of which can change it or stop it, as Laravel's `Pipeline`. The HTTP kernel runs middleware this way. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/pipeline` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Support/slug.ts"
import { app } from '@orieljs/framework'
import { PipelineFactory } from '@orieljs/framework/contracts'

export function slug(title: string): Promise<string> {
  return app(PipelineFactory)
    .make<string>()
    .send(title)
    .through([
      (value, next) => next(value.trim()),
      (value, next) => next(value.toLowerCase()),
      (value, next) => next(value.replace(/\s+/g, '-')),
    ])
    .thenReturn()
}
```

A pipeline takes its value with `send()` and its steps with `through()` or `pipe()`: closures, or classes built by the container, whose `handle(value, next)` is called (`via()` names another method). `then(destination)` runs it and passes the result to the destination, and `thenReturn()` returns the result; both return a promise.

Documentation: https://orieljs.vercel.app/docs/helpers

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
