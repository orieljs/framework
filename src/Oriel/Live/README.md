# @orieljs/live

Server-side Live components for Oriel: Livewire-style components written in TSX, with signed snapshots, actions, events and `Live.test()`. Live is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. Its semantics follow Livewire 3. In an app, import it from `@orieljs/framework` only: `@orieljs/live` is also published on its own, but a separate copy doesn't share the framework's per-request state.

```bash
npm install @orieljs/framework
```

```tsx
// app/Live/Counter.tsx
import { Component } from '@orieljs/framework'

export default class Counter extends Component {
  count = 0

  increment() {
    this.count++
  }

  render() {
    return <button o:click="increment">{this.count}</button>
  }
}
```

```ts
// routes/web.ts
import { Route } from '@orieljs/framework'
import Counter from '../app/Live/Counter'

Route.get('/counter', Counter)
```

Embed a component in any view with `<Live component={Counter} />`. In the browser, components are driven by `@orieljs/live-client`.

Known limitations:

- `o:navigate` does not run scripts in the new page.
- A DOM event whose name contains `-` can't be written as `o:<event>` in TSX, because modifiers are `-` segments (for example `o:model-live`).

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
