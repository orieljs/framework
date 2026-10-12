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

## Typed actions

`this.$action(method, ...arguments)` writes an action for an `o:` directive, typed against the method:

```tsx
<button type="button" o:click={this.$action(this.revokeAdmin, user.id)}>
  Revoke admin
</button>
```

This renders `o:click="revokeAdmin(5)"`, and when `revokeAdmin(id: number)` takes a number,
`this.$action(this.revokeAdmin, String(user.id))` is a type error. The arguments are written as JSON, so pass ids and
plain values (strings, numbers, booleans, `null`, arrays and plain objects): a model arrives as its attributes and a
date as its ISO string, so pass `post.id`, not `post`. The action contains double quotes, so use it as a TSX attribute
value, which escapes them, not inside an HTML string you write by hand. Rendering throws when the method isn't one of
the component's actions (a hook, or a `#private` or `@Locked` method). The types check what your pages send; a crafted
request can still send anything, so an action checks what it is given, as a controller does.

## Confirming an action

`o:confirm` asks before an action runs, as Livewire's `wire:confirm`:

```tsx
<button type="button" class="btn btn-danger" o:click={`delete(${tag.id})`} o:confirm="Delete this tag?">
  Delete
</button>
```

The browser's confirm dialog shows the message (an empty `o:confirm` asks "Are you sure?", and `\n` is a line break),
and the action runs only when it is accepted. `o:confirm-prompt="Type DELETE to confirm|DELETE"` (`o:confirm.prompt`
in plain HTML) asks with a prompt instead, and runs the action only when the answer is exactly the text after the `|`.
It works on any element with an `o:` action: `o:click`, `o:submit` on a form, `o:keydown-enter`, and the others. A
dismissed dialog stops the event, so the actions of the elements around it don't run either. `o:confirm` guards the
actions of the element it sits on: on a form, put it on the `<form>` with the `o:submit`. A button inside a form with
its own `o:click` needs `type="button"` or `-prevent` (`o:click-prevent`), or the browser still submits the form when
the dialog is dismissed.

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

## Status messages announced again

Screen readers announce a status region (`role="status"`) when its text changes. When an action brings the same
message again ("Saved" after a second save), the page doesn't change and nothing is announced. Add `o:announce` to the
region and Live takes the message out and puts it back a moment later, so it is announced again:

```tsx
<p role="status" o:announce>
  {this.#saved ? 'Saved' : ''}
</p>
```

Only actions do this, and an `o:poll` that calls a method counts as one: an update that only syncs `o:model` values,
refreshes or delivers an event leaves the region alone. Keep a status for one response (a `#private` field, or a
flashed `status`), so that any other update clears it; a status kept in a public property is announced again by every
action until it changes, which in a polled component is every tick. Keep an `o:announce` region to text: its children
are taken out for 100 ms, so a button or input inside it would lose focus.

## Known limitations

- `o:navigate` does not run scripts in the new page.
- A DOM event whose name contains `-` can't be written as `o:<event>` in TSX, because modifiers are `-` segments (for example `o:model-live`).

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
