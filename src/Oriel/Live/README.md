# @orieljs/live

Server-side Live components for Oriel: Livewire-style components written in TSX, with signed snapshots, actions, events and `Live.test()`. Live is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. Its semantics follow Livewire 3. In an app, import it from `@orieljs/framework` only: `@orieljs/live` is also published on its own, but a separate copy doesn't share the framework's per-request state.

```bash
npm install @orieljs/framework
```

```tsx title="app/Live/Counter.tsx"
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

```ts title="routes/web.ts"
// @filename: app/Live/Counter.tsx
import { Component } from '@orieljs/framework'
export default class Counter extends Component { render() { return <p /> } }
// ---cut---
import { Route } from '@orieljs/framework'
import Counter from '../app/Live/Counter'

Route.get('/counter', Counter)
```

Embed a component in any view with `<Live component={Counter} />`. In the browser, components are driven by `@orieljs/live-client`. Public fields are a component's state and its public methods are actions. `mount()` and `render()` may be async (`const user = await request().user<User>()`), and `await this.validate(rules)` returns the validated data, typed from the rules.

## Typed actions

`this.$action(method, ...arguments)` writes an action for an `o:` directive, typed against the method:

```tsx title="app/Live/Drafts.tsx"
import { Component } from '@orieljs/framework'
import { Post } from '../Models/Post'

export default class Drafts extends Component {
  async publish(id: number) {
    const post = await Post.findOrFail(id)
    post.published_at = new Date()
    await post.save()
  }

  async render() {
    const drafts = await Post.whereNull('published_at').get()
    return (
      <ul>
        {drafts.map((post) => (
          <li>
            {post.title}
            <button type="button" o:click={this.$action(this.publish, post.id)}>Publish</button>
          </li>
        ))}
      </ul>
    )
  }
}
```

For post 5 this renders `o:click="publish(5)"`, and since `publish(id: number)` takes a number,
`this.$action(this.publish, String(post.id))` is a type error. The arguments are written as JSON, so pass ids and
plain values (strings, numbers, booleans, `null`, arrays and plain objects): a model arrives as its attributes and a
date as its ISO string, so pass `post.id`, not `post`. The action contains double quotes, so use it as a TSX attribute
value, which escapes them, not inside an HTML string you write by hand. Rendering throws when the method isn't one of
the component's actions (a hook, or a `#private` or `@Locked` method). The types check what your pages send; a crafted
request can still send anything, so an action checks what it is given, as a controller does.

## Confirming an action

`o:confirm` asks before an action runs, as Livewire's `wire:confirm`:

```tsx
declare const tag: { id: number }
// ---cut---
<button type="button" class="btn btn-danger" o:click={`delete(${tag.id})`} o:confirm="Delete this tag?">
  Delete
</button>
```

The browser's confirm dialog shows the message (an empty `o:confirm` asks "Are you sure?", and `\n` is a line break),
and the action runs only when it is accepted. `o:confirm-prompt="Type DELETE to confirm|DELETE"` (`o:confirm.prompt`
in plain HTML) asks with a prompt instead, and runs the action only when the answer is exactly the text after the `|`.
It works on any element with an `o:` action: `o:click`, `o:submit` on a form, `o:keydown-enter`, and the others. A
dismissed dialog stops the event, so the actions of the elements around it don't run either. With `-once`, a dismissed
dialog doesn't use the action up. `o:confirm` guards the actions of the element it sits on: on a form, put it on the
`<form>` with the `o:submit`. A button inside a form with its own `o:click` needs `type="button"` or `-prevent`
(`o:click-prevent`), or the browser still submits the form when the dialog is dismissed.

## Pagination

```tsx title="app/Live/Posts.tsx"
import { Component, Pagination, WithPagination } from '@orieljs/framework'
import { Post } from '../Models/Post'

export default class Posts extends WithPagination(Component) {
  search = ''

  async updatedSearch() {
    await this.resetPage()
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
`nextPage`, `previousPage`, `gotoPage(n)`, `setPage(n)` and `resetPage` move it (they are async, so await them in your
own methods); `<Pagination>` renders them as buttons with the kits' `btn` classes. The page starts at 1 and isn't kept
in the address bar.

## File uploads

```tsx title="app/Live/ProfilePhoto.tsx"
import { Component, TemporaryUploadedFile, WithFileUploads } from '@orieljs/framework'

export default class ProfilePhoto extends WithFileUploads(Component) {
  photo: TemporaryUploadedFile | null = null

  async save() {
    const { photo } = await this.validate({ photo: 'required|image|max:1024' })
    await photo.store('photos')
    this.reset('photo')
  }

  render() {
    return (
      <form o:submit="save">
        <input type="file" o:model="photo" />
        {this.photo?.isPreviewable() ? <img src={this.photo.temporaryUrl()} alt="Preview" /> : null}
        <button type="submit">Save</button>
      </form>
    )
  }
}
```

In a `WithFileUploads` component, `o:model` on a file input uploads the picked file at once, to a temporary
directory, and sets the property to a `TemporaryUploadedFile` (an array of them with `multiple`). Validate it with the
file rules, preview it with `temporaryUrl()` (a signed link, for images, audio and video), and `store()` it. In tests,
`Live.test()`'s `set('photo', file)` uploads a file the same way. Every upload must also pass
`live.temporary_file_upload.rules`, which allow 12 MB (`max:12288`), but a request body larger than
`http.max_body_size` (8 MB, for every request) gets a 413: raise it in `config/http.ts` to accept files up to the
rule's size.

## Lazy components

```tsx title="app/Live/PostCount.tsx"
import { Component } from '@orieljs/framework'
import { Post } from '../Models/Post'

export default class PostCount extends Component {
  static override lazy = true
  count = 0

  async mount() {
    this.count = await Post.count()
  }

  placeholder() {
    return <p>Counting posts…</p>
  }

  render() {
    return <p>{this.count} posts</p>
  }
}
```

With `static override lazy = true`, each `<Live component={PostCount} />` (and the full page) renders the
placeholder first and mounts the component once it scrolls into view. `lazy` on one embed makes that embed lazy,
`lazy="on-load"` mounts it as soon as the page loads, and `lazy={false}` turns `static lazy` off. Without
`placeholder()`, the placeholder is the `live.lazy_placeholder` view, else an empty `<div>`; it needs the same root
element as `render()`.

## Navigating

`<a href="/posts" o:navigate>` shows the next page without a full reload: Live fetches it (from `mousedown`, or on
hover with `o:navigate-hover`), merges its `<head>`, swaps the `<body>` and starts the new page's components.
`this.redirect(url, { navigate: true })` does the same from an action. The new page's scripts run as on a full load,
except a `<head>` script the page already has, and a `<body>` script marked `data-navigate-once` that an earlier page
already ran.

## Middleware on updates

Each update re-runs the `auth`, `verified`, `guest`, `can` and `password.confirm` middleware of the route that rendered the page
(Livewire's persistent middleware), with that route's parameters bound again, so `can:update,post` sees the post. A
signed-out tab gets a 401 and a user who lost the ability a 403, before the component's actions run. On a page behind
one of these middleware, a model deleted since the page rendered gets a 404 too; a page with none binds nothing on
updates. The list is `live.persistent_middleware`, which a `config/live.ts` of your own can set.

## Flash data in updates

A status an action flashes (`session().flash('status', 'Saved.')`) shows in that update's response only, unless the
action redirects or navigates: then it is there on the next page. Component state is unaffected.

## Status messages announced again

Screen readers announce a status region (`role="status"`) when its text changes. When an action brings the same
message again ("Saved" after a second save), the page doesn't change and nothing is announced. Add `o:announce` to the
region and Live takes the message out and puts it back a moment later, so it is announced again:

```tsx title="app/Live/Settings.tsx"
import { Component } from '@orieljs/framework'

export default class Settings extends Component {
  name = ''
  #saved = false

  save() {
    this.#saved = true
  }

  render() {
    return (
      <form o:submit="save">
        <input o:model="name" aria-label="Name" />
        <button type="submit">Save</button>
        <p role="status" o:announce>
          {this.#saved ? 'Saved' : ''}
        </p>
      </form>
    )
  }
}
```

Only actions do this, and an `o:poll` that calls a method counts as one: an update that only syncs `o:model` values,
refreshes or delivers an event leaves the region alone. Keep a status for one response (a `#private` field, or a
flashed `status`), so that any other update clears it; a status kept in a public property is announced again by every
action until it changes, which in a polled component is every tick. Keep an `o:announce` region to text: its children
are taken out for 100 ms, so a button or input inside it would lose focus.

## Known limitations

- A DOM event whose name contains `-` can't be an `o:<event>` action, because `-` (and `.`) separate the modifiers (for example `o:model-live`).
- `temporaryUrl()` previews don't answer range requests, which Safari needs to play a `<video>`.

Documentation: https://orieljs.vercel.app/docs/live

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
