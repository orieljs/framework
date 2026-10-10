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

## Pagination

```tsx
import { Component, Pagination, WithPagination } from '@orieljs/framework'
import { Post } from '../Models/Post'

export default class Posts extends WithPagination(Component) {
  search = ''

  updatedSearch() {
    this.resetPage()
  }

  async render() {
    const posts = await Post.whereLike('title', `%${this.search}%`).latest().paginate(10)
    return (
      <div>
        <input o:model-live="search" aria-label="Search" />
        {posts.items().map((post) => <p>{post.title}</p>)}
        <Pagination paginator={posts} class="flex gap-2" />
      </div>
    )
  }
}
```

`paginate()` in the component (in `render()`, in `mount()`, in actions and the update hooks, or in a `@Computed`
getter any of them reads) shows the component's `page`, and its links are built on the page's URL. The actions
`nextPage`, `previousPage`, `gotoPage(n)`, `setPage(n)` and `resetPage` move it; `<Pagination>` renders them as
buttons with the kits' `btn` classes. The page starts at 1 and isn't kept in the address bar.

## Middleware on updates

Each update re-runs the `auth`, `verified`, `guest` and `can` middleware of the route that rendered the page
(Livewire's persistent middleware), with that route's parameters bound again, so `can:update,post` sees the post. A
signed-out tab gets a 401 and a user who lost the ability a 403, before the component's actions run. On a page behind
one of these middleware, a model deleted since the page rendered gets a 404 too; a page with none binds nothing on
updates. The list is `live.persistent_middleware` in `config/live.ts`.

## Flash data in updates

A status an action flashes (`session().flash('status', 'Saved.')`) shows in that update's response only, unless the
action redirects or navigates: then it is there on the next page. Component state is unaffected.

## Known limitations

- `o:navigate` does not run scripts in the new page.
- A DOM event whose name contains `-` can't be written as `o:<event>` in TSX, because modifiers are `-` segments (for example `o:model-live`).

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
