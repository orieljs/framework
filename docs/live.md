# Live

Live components are classes on the server that render TSX and answer the browser's clicks and input. You write no
client code: Live sends each action to the server and swaps in the new HTML.

## Introduction

A Live component keeps its state in public fields and its actions in public methods. Its page carries the state,
signed; when the user clicks a button with `o:click="increment"`, the browser sends the state and the call, the
server runs `increment()` and renders the component again, and the browser patches the page with the new HTML.

Live follows Livewire 3: its components, directives, hooks and events work as Livewire's do, with `o:` in place of
`wire:`. The Live starter kit (`npm create @orieljs@latest blog -- --live`) is built with it, and is a good place to see
whole pages.

Live is part of `@orieljs/framework`. Import everything from there: `@orieljs/live` is published on its own too, but a
separate copy doesn't share the framework's per-request state.

### The client script

In the browser, `@orieljs/live-client` starts the components on the page. The Live kit starts it in
`resources/js/app.ts`, which the layout loads with `vite()`:

```ts title="resources/js/app.ts"
import { Live } from '@orieljs/live-client'

Live.start()
```

Updates go to `POST /oriel/live/update`, a route in the `web` middleware group, so your sessions, the signed-in user
and CSRF protection apply to them. The client sends the CSRF token from the `XSRF-TOKEN` cookie.

## Components

### Creating components

`make:live` writes a component in `app/Live`, and `--test` a test for it in `tests/Feature/Live`:

```sh
node oriel make:live Counter

node oriel make:live Posts/CreatePost --test
```

A component is the default export of its file. Give it state and actions:

```tsx title="app/Live/Counter.tsx"
import { Component } from '@orieljs/framework'

export default class Counter extends Component {
  count = 0

  increment() {
    this.count++
  }

  decrement() {
    this.count--
  }

  render() {
    return (
      <div>
        <h1>{this.count}</h1>

        <button type="button" o:click="increment">+</button>
        <button type="button" o:click="decrement">-</button>
      </div>
    )
  }
}
```

`render()` returns the component's HTML, with one root element. It can be async, to read the database.

Oriel registers the components in `app/Live` at boot, by their path: `app/Live/Posts/CreatePost.tsx` is named
`posts.create-post`. `Live.component('counter', Counter)` registers one that lives elsewhere.

### Rendering components

`<Live>` renders a component in any view, or in another component:

```tsx
// @filename: app/Live/Counter.tsx
import { Component } from '@orieljs/framework'
export default class Counter extends Component {
  count = 0
  render() {
    return <p />
  }
}
// ---cut---
import Counter from './app/Live/Counter'

const page = (
  <main>
    <Live component={Counter} />
  </main>
)
```

`component` also takes a registered name, `<Live component="counter" />`. Outside TSX, `await live(Counter)` gives the
component's first render: `(await live(Counter)).toHtml()` is its HTML.

#### Passing parameters

The other props are the component's mount parameters. Each one whose name is a field of the component sets that field,
and `mount()` receives them all:

```tsx
// @filename: app/Live/Counter.tsx
import { Component } from '@orieljs/framework'
export default class Counter extends Component {
  count = 0
  render() {
    return <p />
  }
}
// ---cut---
import Counter from './app/Live/Counter'

const page = <Live component={Counter} count={3} />
```

### Full-page components

A component can be a whole page: give it to a route as its action.

```ts title="routes/web.ts"
// @filename: app/Live/Counter.tsx
import { Component } from '@orieljs/framework'
export default class Counter extends Component {
  render() {
    return <p />
  }
}
// ---cut---
import { Route } from '@orieljs/framework'
import Counter from '../app/Live/Counter'

Route.get('/counter', Counter)
```

The page is the component inside a layout view, `components.layouts.app` unless `live.layout` names another. The
layout receives the component's HTML as `children`, and `static title` as `title`. `static layout` picks a layout for
one component:

```tsx title="app/Live/Auth/Login.tsx"
import { Component } from '@orieljs/framework'

export default class Login extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Log in'

  render() {
    return <form>...</form>
  }
}
```

The route's parameters are mount parameters. A parameter named after a model is [bound](routing.md#implicit-binding)
first, so `post` is the `Post`:

```tsx title="app/Live/ShowPost.tsx"
import { Component } from '@orieljs/framework'
import type { Post } from '../Models/Post'

export default class ShowPost extends Component {
  post!: Post

  render() {
    return (
      <article>
        <h1>{this.post.title}</h1>
      </article>
    )
  }
}
```

```ts title="routes/web.ts"
// @filename: app/Live/ShowPost.tsx
import { Component } from '@orieljs/framework'
export default class ShowPost extends Component {
  render() {
    return <p />
  }
}
// ---cut---
import { Route } from '@orieljs/framework'
import ShowPost from '../app/Live/ShowPost'

Route.get('/posts/{post}', ShowPost).name('posts.show')
```

## Properties

A component's fields are its state. The page keeps them between requests, and `render()` reads them:

```tsx title="app/Live/TodoList.tsx"
import { Component } from '@orieljs/framework'

export default class TodoList extends Component {
  todos: string[] = []
  todo = ''

  add() {
    this.todos.push(this.todo)
    this.reset('todo')
  }

  render() {
    return (
      <form o:submit="add">
        <input type="text" o:model="todo" aria-label="Todo" />
        <button type="submit">Add</button>

        <ul>
          {this.todos.map((todo) => (
            <li>{todo}</li>
          ))}
        </ul>
      </form>
    )
  }
}
```

`reset('todo')` puts a field back to its first value, and `reset()` all of them.

A field holds a string, number, boolean, `null`, `Date`, an array or a plain object of those, a saved model, a
collection or an uploaded file. A model is kept as its class and key, and read from the database again on each update.
Anything else, such as an instance of your own class, throws when the component renders, naming the field.

> [!WARNING]
> The page carries the state as JSON. It is signed, so a changed value is refused, but anyone can read it: keep
> secrets out of fields. A `#private` field isn't state: it starts again on each request.

### Locked properties

The browser can set a field: an input with `o:model`, or a crafted request. `@Locked` stops it, for a field your code
sets and the browser must not change, such as an ID:

```tsx title="app/Live/EditPost.tsx"
import { Component, Locked } from '@orieljs/framework'

export default class EditPost extends Component {
  @Locked
  id = 0

  render() {
    return <div>{this.id}</div>
  }
}
```

A field whose name starts with `_`, and a field holding a model or a collection, can't be set from the browser either.
To edit a model's attributes, copy them to fields and save them in an action.

### Computed properties

`@Computed` caches a getter for the rest of the request. It isn't state, and isn't sent to the browser:

```tsx title="app/Live/ShowUser.tsx"
import { Component, Computed } from '@orieljs/framework'
import { User } from '../Models/User'

export default class ShowUser extends Component {
  userId = 1

  @Computed
  get user() {
    return User.findOrFail(this.userId)
  }

  async render() {
    const user = await this.user

    return <h1>{user.name}</h1>
  }
}
```

Decorators work in your app, under Bun and Node, and in your tests: a new app's `vitest.config.ts` has the
`decorators()` plugin that lowers them for Node. Without decorators, `static locked = ['id']`,
`static computed = ['user']` and `static listeners = { 'post-created': 'updatePostList' }` do the same.

## Actions

A public method is an action, which `o:click`, `o:submit` or any other `o:<event>` calls:

```tsx
<button type="button" o:click="save">Save</button>
```

Hooks, getters, `@Locked` methods, and methods whose name starts with `_` or `#` aren't actions.

> [!WARNING]
> Every action can be called by anyone who can see the page, with any arguments. Check that the user may do what the
> action does, as you would in a controller.

### Passing parameters

The call is written as the method's name, with its arguments in JSON (single quotes work too, as in `'Hello'`):

```tsx
declare const post: { id: number }
// ---cut---
<button type="button" o:click={`delete(${post.id})`}>Delete</button>
```

`this.$action()` writes it for you, typed against the method:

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
            <button type="button" o:click={this.$action(this.publish, post.id)}>
              Publish
            </button>
          </li>
        ))}
      </ul>
    )
  }
}
```

For post 5, this renders `o:click="publish(5)"`; `this.$action(this.publish, String(post.id))` is a type error, since
`publish()` takes a number. Pass IDs and plain values: a model arrives as its attributes, and a date as its ISO string.
Rendering throws when the method isn't one of the component's actions.

> [!NOTE]
> Livewire writes the call in Blade, `wire:click="publish({{ $post->id }})"`. `$action()` is Oriel's: TSX can check
> the method and its arguments.

In TSX, the `o:` attributes are type-checked: [Views](views.md#live-components) shows what TypeScript catches.

### Event modifiers

Modifiers follow the event, joined by `-`:

```tsx
const form = (
  <form o:submit="save">
    <input type="text" o:keydown-enter="search" aria-label="Search" />

    <a href="#" o:click-prevent="toggle">
      Toggle
    </a>
  </form>
)
```

| Modifier | What it does |
| --- | --- |
| `prevent` | Calls `preventDefault()` |
| `stop` | Calls `stopPropagation()` |
| `self` | Runs only when the event's target is the element itself |
| `once` | Runs once |
| `window`, `document` | Listens on the window, or the document |
| `passive`, `capture` | Accepted, and change nothing: Live listens once for each type of event |
| A key, such as `enter`, `escape`, `space`, `tab` or `down` | On a key event, runs only for that key |

`o:submit` always prevents the form's own submission, `-once` included. With `-self`, a form inside the element is
left to submit as usual, and so is every other form once a page-wide `-once` (`-window`, `-document`) has run; the
directive's own form, or one inside its element, stays prevented.

> [!NOTE]
> In TSX, modifiers are joined by `-`, as in `o:click-prevent`; in plain HTML, Livewire's `.` works too
> (`o:click.prevent`). A DOM event whose name has a `-` in it can't be written as an `o:` action.

### Magic actions

| Action | What it does |
| --- | --- |
| `$refresh` | Renders the component again |
| `$set('title', 'Hello')` | Sets a field |
| `$toggle('open')` | Flips a boolean field |
| `$dispatch('post-created', { 'id': 1 })` | Dispatches an event, in the browser |
| `$commit` | Sends the pending `o:model` values |

```tsx
<button type="button" o:click="$toggle('open')">Menu</button>
```

### Confirming an action

`o:confirm` asks before the action runs:

```tsx
declare const tag: { id: number }
// ---cut---
<button type="button" o:click={`delete(${tag.id})`} o:confirm="Delete this tag?">
  Delete
</button>
```

The browser's confirm dialog shows the message; an empty `o:confirm` asks "Are you sure?". `o:confirm-prompt` asks
for a typed answer, and runs the action only when it matches the text after the `|`:

```tsx
<button type="button" o:click="destroy" o:confirm-prompt="Type DELETE to confirm|DELETE">
  Delete account
</button>
```

A dismissed dialog stops the event, so the actions around the element don't run either, and doesn't use up a `-once`
action. On a form, put `o:confirm` on the `<form>` with its `o:submit`. A button inside a form with its own `o:click`
needs `type="button"`, or the browser submits the form when the dialog is dismissed.

## Data binding

`o:model` binds an input to a field. The value is sent with the component's next request:

```tsx
const input = <input type="text" o:model="title" aria-label="Title" />
```

| Directive | Sends the value |
| --- | --- |
| `o:model` | With the next action |
| `o:model-live` | As you type, after 150 ms without a key press |
| `o:model-live-debounce-500ms` | As you type, after 500 ms |
| `o:model-blur` | When the input loses focus |
| `o:model-change` | When the input's value changes (Livewire's `.lazy`, which works too) |
| `o:model-number` | With the next action, as a number |

Checkboxes, radio buttons and selects are bound the same way. A checkbox gives `true` or `false`, or with a field that
is an array, the values of the checked boxes.

A dotted name binds a nested value: `o:model="form.title"`.

## Lifecycle hooks

| Hook | Runs |
| --- | --- |
| `boot()` | On every request, first |
| `mount(params)` | Once, when the component is first rendered |
| `hydrate()` | On every update, before anything else changes |
| `updating(name, value)`, `updated(name, value)` | Before and after the browser sets a field |
| `updatingTitle(value, key)`, `updatedTitle(value, key)` | Before and after the browser sets `title` |
| `rendering()`, `rendered(html)` | Before and after `render()` |
| `dehydrate()` | On every request, last |

A hook can be async. `updatedTitle()` is named after the field in StudlyCase, and on a nested name, such as
`form.title`, `updatedForm()` runs with `key` set to `'title'`.

```tsx title="app/Live/Search.tsx"
import { Component } from '@orieljs/framework'

export default class Search extends Component {
  search = ''

  updatedSearch(value: string) {
    this.search = value.trim()
  }

  render() {
    return <input type="search" o:model-live="search" aria-label="Search" />
  }
}
```

> [!NOTE]
> Livewire's `booted()` and `exception()` hooks aren't called in Oriel.

## Validation

`this.validate()` checks fields against rules, and returns the valid values, typed from the rules. A failed
validation stops the action, and the component renders with its errors in `this.errors`:

```tsx title="app/Live/CreatePost.tsx"
import { Component, request, Str } from '@orieljs/framework'
import type { User } from '../Models/User'

export default class CreatePost extends Component {
  title = ''
  body = ''

  async save() {
    const data = await this.validate({
      title: 'required|string|max:255',
      body: 'required|string',
    })

    const user = (await request().user<User>())!

    await user.posts().create({ ...data, slug: Str.slug(data.title) })

    this.redirect('/posts')
  }

  render() {
    return (
      <form o:submit="save">
        <input type="text" o:model="title" aria-label="Title" />
        {this.errors.has('title') && <p class="error">{this.errors.first('title')}</p>}

        <textarea o:model="body" aria-label="Body" />
        {this.errors.has('body') && <p class="error">{this.errors.first('body')}</p>}

        <button type="submit">Save</button>
      </form>
    )
  }
}
```

`addError(key, message)` adds an error of your own, and `resetErrorBag()` clears them, or those of the keys you give.
[Validation](validation.md) lists the rules.

A component's fields aren't a request's input, so an empty one is `''`, not `null`: `nullable|integer` passes an
empty `age` and returns `''`. Start such a field at `null` (`age: number | null = null`) when it is optional.

## Events

`this.dispatch()` sends an event. Any component on the page with an `@On` method for it runs the method, with the
event's parameters:

```tsx title="app/Live/CreatePost.tsx"
import { Component } from '@orieljs/framework'

export default class CreatePost extends Component {
  title = ''

  save() {
    // ...

    this.dispatch('post-created', { title: this.title })
  }

  render() {
    return <form o:submit="save">...</form>
  }
}
```

```tsx title="app/Live/Dashboard.tsx"
import { Component, On } from '@orieljs/framework'

export default class Dashboard extends Component {
  status = ''

  @On('post-created')
  updatePostList({ title }: Record<string, unknown>) {
    this.status = `Created ${String(title)}`
  }

  render() {
    return <p>{this.status}</p>
  }
}
```

`dispatch(...).to(Dashboard)` sends it only to the components of that class, and `dispatch(...).self()` only to the
component that sent it. A component listening for an event re-renders after its method runs.

Events are browser events on `window`, so your scripts can send and receive them:

```ts
import { Live } from '@orieljs/live-client'

Live.dispatch('post-created', { title: 'Hello' })

Live.on('post-created', ({ title }) => {
  console.log(title)
})
```

## Loading states

`o:loading` shows an element while the component's request runs:

```tsx
const form = (
  <form o:submit="save">
    <button type="submit">Save</button>

    <span o:loading>Saving...</span>
  </form>
)
```

| Directive | While the request runs |
| --- | --- |
| `o:loading` | Shows the element, which is hidden otherwise |
| `o:loading-remove` | Hides the element |
| `o:loading-class="opacity-50"` | Adds the classes (`o:loading-class-remove` removes them) |
| `o:loading-attr="disabled"` | Sets the attribute |
| `o:loading-delay` | Waits 200 ms first, so a quick request shows nothing |

`o:target` limits it to some actions or fields: `o:target="save"`, or `o:target="save,title"`.

### Polling

`o:poll` re-renders the component every 2.5 seconds, or calls a method:

```tsx
const stats = (
  <div o:poll-15s="refreshStats">
    <p>Visitors today</p>
  </div>
)
```

`o:poll-500ms` and `o:poll-15s` change the interval. Polling pauses while the browser tab is in the background, unless
you add `-keep-alive`, and with `-visible` it runs only while the element is in view.

### Offline state

`o:offline` shows an element while the browser is offline, and takes the same `-remove`, `-class` and `-attr` forms as
`o:loading`:

```tsx
<p o:offline>You are offline.</p>
```

## Nesting components

A component can render other components with `<Live>`. Give each child in a list an `o:key`, so Live knows which is
which when the list changes:

```tsx
// @filename: app/Live/TodoItem.tsx
import { Component } from '@orieljs/framework'
export default class TodoItem extends Component {
  render() {
    return <li />
  }
}
// ---cut---
import TodoItem from './app/Live/TodoItem'

declare const todos: { id: number; title: string }[]

const list = (
  <ul>
    {todos.map((todo) => (
      <Live component={TodoItem} o:key={todo.id} todo={todo} />
    ))}
  </ul>
)
```

A child keeps its own state. When the parent renders again, a child that is already on the page isn't mounted again:
send it new values with an event.

## Lazy loading

A slow component can render a placeholder first, and load once it scrolls into view:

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
    return <p>Counting posts...</p>
  }

  render() {
    return <p>{this.count} posts</p>
  }
}
```

`lazy` on one `<Live>` makes that one lazy, `lazy="on-load"` loads it as soon as the page has loaded, and
`lazy={false}` turns `static lazy` off. Without `placeholder()`, the placeholder is the `live.lazy_placeholder` view,
or an empty `<div>`. Give the placeholder the same root element as `render()`.

## Pages cached without a session

A page that is the same for every visitor can be cached by a CDN (see
[Caching pages on the CDN](deployment.md#caching-pages-on-the-cdn)), and its Live components still work. Such a page
leaves `StartSession` and `VerifyCsrfToken` out, so it comes with no session and no `XSRF-TOKEN` cookie. Before its
first update, the client asks `/oriel/live/session` for both, once for the whole page, and then sends the update with
the token:

```ts title="routes/web.ts"
import { Route, StartSession, VerifyCsrfToken, view } from '@orieljs/framework'

Route.get('/docs/{page}', (page: string) => view('docs', { page }))
  .middleware('cache.headers:public;s_maxage=86400;stale_while_revalidate=60')
  .withoutMiddleware(StartSession, VerifyCsrfToken)
```

The cached HTML is the same for everyone, so render nothing there that belongs to one visitor: no name, no flashed
message, no CSRF field. A lazy component suits such a page: its placeholder is cached, and what it shows for this
visitor comes with its own load. `Live.start({ sessionUri })` moves the session route if you moved the update route.

## Pagination

`WithPagination` gives a component a page, which `paginate()` uses:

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
        <input type="search" o:model-live="search" aria-label="Search" />

        {posts.items().map((post) => (
          <p>{post.title}</p>
        ))}

        <Pagination paginator={posts} />
      </div>
    )
  }
}
```

`<Pagination>` renders the page buttons. The actions `nextPage`, `previousPage`, `gotoPage(n)`, `setPage(n)` and
`resetPage` move the page; they are async, so `await` them in your own methods. The page starts at 1.

> [!NOTE]
> Livewire keeps the page in the URL's query string. Oriel keeps it in the component: a reload starts at page 1.

## File uploads

In a `WithFileUploads` component, `o:model` on a file input uploads the file as soon as it is picked, and sets the
field to a `TemporaryUploadedFile`:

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
        <input type="file" o:model="photo" aria-label="Photo" />

        {this.photo?.isPreviewable() && <img src={this.photo.temporaryUrl()} alt="Preview" />}

        <button type="submit">Save</button>
      </form>
    )
  }
}
```

With `multiple`, the field is an array of files. A temporary file has the methods of an [uploaded
file](requests.md#files), such as `store()` and `storeAs()`, and `temporaryUrl()`, a signed link that previews an image,
audio or video.
`store()` moves the temporary file, so reset the property afterwards, as above: a second `store()`, or `temporaryUrl()`
after it, throws `UploadAlreadyStoredError`.

Temporary files go in `live-tmp` on your default disk, and [Storage](storage.md#live-uploads) explains how they are
cleaned up. `o:loading` shows while a file uploads, and these browser events follow it, on the input:
`live-upload-start`, `live-upload-progress` (with `detail.progress`, from 0 to 100), `live-upload-finish`,
`live-upload-error` and `live-upload-cancel`. Their names have a `-`, so listen for them with `addEventListener()`
rather than an `o:` directive.

> [!WARNING]
> Every upload must also pass `live.temporary_file_upload.rules`, which allow 12 MB. A request body larger than
> `http.max_body_size`, 8 MB, gets a 413, and the field gets "The photo failed to upload.". To accept files up to the
> rule's size, raise `max_body_size` in `config/http.ts`. On Vercel, a function takes request bodies up to 4.5 MB
> whatever `max_body_size` says, so larger files need another way in ([Live uploads](storage.md#live-uploads)).

## Navigating

`o:navigate` on a link shows the next page without a full reload. Live fetches the page, merges its `<head>`, swaps
the `<body>` and starts its components:

```tsx
const nav = (
  <nav>
    <a href="/dashboard" o:navigate>
      Dashboard
    </a>
    <a href="/posts" o:navigate-hover>
      Posts
    </a>
  </nav>
)
```

The fetch starts on `mousedown`, or with `-hover`, when the pointer rests on the link. The new page's scripts run,
except a `<head>` script the page already has, and a `<body>` script marked `data-navigate-once` that an earlier page
ran. Unlike a full load, an inline script runs as soon as it is inserted, without waiting for an external script above
it; write the URLs in `<head>` absolute or from the root (`/build/...`).

Some pages load in full instead: one that a redirect takes to another origin, and one whose tracked assets changed.
The tags `vite()` writes carry `data-navigate-track`, so after a deploy, the first page with the new build's files
loads in full, rather than run the new bundle beside the old one.

> [!WARNING]
> Under a Content Security Policy with a nonce per request, as `vite().useCspNonce()` makes, the scripts of a page
> reached with `o:navigate` carry that page's nonce, which the current page's policy doesn't allow, so they are
> blocked. In such an app, use `o:navigate` only for links to pages without scripts of their own.

### Redirects

An action redirects with `this.redirect(url)`, or `this.redirectRoute(name, params)` for a named route. Add
`{ navigate: true }` to go there as `o:navigate` does:

```ts
declare const component: Component
// ---cut---
component.redirect('/posts', { navigate: true })
```

A message an action flashes, `session().flash('status', 'Saved.')`, is in that update's response only, unless the
action redirects: then it is there on the next page.

## Middleware on updates

Each update runs the `auth`, `verified`, `guest`, `can` and `password.confirm` middleware of the route that rendered
the page again, with that route's parameters, before the component's actions. A user who signed out in another tab gets
a 401, one who lost an ability a 403, and one whose [password confirmation](authentication.md#password-confirmation)
ran out a 423. On a 401, or on the 423 `password.confirm` answers, the page reloads, so its middleware sends the browser
to log in or to confirm the password. Any other 423 fails the request (`live:request-failed`). It reloads once: a second
401 or 423 within ten minutes, before an update succeeds, leaves the page as it is, and stops an `o:poll` on a 401. The
list is `live.persistent_middleware`.

## Announcing status messages

Screen readers announce a status region, `role="status"`, when its text changes. When an action brings the same
message again, such as "Saved" after a second save, nothing changes and nothing is announced. `o:announce` makes Live
take the message out and put it back, so it is announced again:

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
        <input type="text" o:model="name" aria-label="Name" />
        <button type="submit">Save</button>

        <p role="status" o:announce>
          {this.#saved ? 'Saved' : ''}
        </p>
      </form>
    )
  }
}
```

Only actions do this: an update that only sends `o:model` values, refreshes or delivers an event leaves the region
alone. Keep a status for one response, in a `#private` field or a flashed message, so the next update clears it. Keep
the region to text: its children are taken out for 100 ms, so a button in it would lose focus.

## The JavaScript API

`window.Live` is the client, once `Live.start()` has run:

| Method | What it does |
| --- | --- |
| `Live.find(id)`, `Live.first()`, `Live.all()`, `Live.getByName(name)` | Finds components on the page |
| `Live.dispatch(name, params)`, `Live.dispatchTo(component, name, params)` | Dispatches an event |
| `Live.on(name, callback)` | Listens for an event; returns the function that stops listening |
| `Live.navigate(url)` | Goes to a page as `o:navigate` does |
| `Live.settled()` | Resolves once no request or upload is running |

A component has `get(name)`, `set(name, value)`, which sends the value with the next request, `call(method, params)`,
with the arguments in an array, `call('publish', [5])`, which resolves with the action's return value, and `commit()`.

## Live in an Inertia app

An [Inertia](inertia.md) app can have Live pages too, as a Laravel app can have Livewire pages beside Inertia's. Each
page is one or the other: the Inertia pages keep their root view and client, and the Live pages get a layout and a
client of their own.

Add `@orieljs/live-client` to the app, and give Vite a second input that starts it:

```ts title="resources/js/live.ts"
import { Live } from '@orieljs/live-client'

Live.start()
```

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [oriel({ framework: 'react', input: ['resources/css/app.css', 'resources/js/app.tsx', 'resources/js/live.ts'] })],
})
```

The Live pages' layout loads that input with `vite()`, and the Inertia root view doesn't, so neither page runs the
other's client. Name the layout in `config/live.ts`, or on a component with `static layout`:

```tsx title="resources/views/components/layouts/live.tsx"
import { vite, type Renderable } from '@orieljs/framework'

export default function LiveLayout({ title, children }: { title?: string; children?: Renderable }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title}</title>
        {vite(['resources/css/app.css', 'resources/js/live.ts'])}
      </head>
      <body>{children}</body>
    </html>
  )
}
```

```ts title="config/live.ts"
export default {
  layout: 'components.layouts.live',
}
```

A component's route sits beside the Inertia ones:

```ts title="routes/web.ts"
// @filename: app/Live/Counter.tsx
import { Component } from '@orieljs/framework'
export default class Counter extends Component {
  render() {
    return <p />
  }
}
// ---cut---
import { Route } from '@orieljs/framework'
import Counter from '../app/Live/Counter'

Route.inertia('/', 'Welcome')
Route.get('/counter', Counter).middleware('auth')
```

Both kinds of page share the session, so a user signs in once. The Inertia middleware's shared props reach the
Inertia pages only; a Live component reads what it needs itself, such as `request().user()`. Live's updates go through
the `web` group, the Inertia middleware with them, which lets them pass, as they aren't Inertia visits.

To go from an Inertia page to a Live page, use a plain `<a>`: the browser loads the page in full. Inertia's `<Link>`
expects an Inertia response, which a Live page isn't. From a Live page, `o:navigate` to an Inertia page loads it in
full too: the Inertia root view's `vite()` tags track another entry, so Live doesn't swap it in.

## Configuration

Live's settings are under `live`. A new app has no `config/live.ts`; add one to change them:

| Key | Default | What it is |
| --- | --- | --- |
| `class_path` | `app/Live` | The folder whose components are registered at boot |
| `layout` | `components.layouts.app` | The layout of full-page components |
| `lazy_placeholder` | none | The view lazy components show before they load |
| `persistent_middleware` | `auth`, `verified`, `guest`, `can`, `password.confirm` | The page route's middleware each update runs again |
| `temporary_file_upload.disk` | Your default disk | Where uploads wait until they are stored |
| `temporary_file_upload.directory` | `live-tmp` | The folder on that disk |
| `temporary_file_upload.rules` | `required`, `file`, `max:12288` | The rules every upload must pass |
| `temporary_file_upload.middleware` | `throttle:60,1` | The upload route's middleware |
| `temporary_file_upload.max_upload_time` | `5` | Minutes a signed upload URL stays valid |
| `temporary_file_upload.preview_mimes` | Images, audio and video | The types `temporaryUrl()` previews |
| `temporary_file_upload.cleanup` | `true` | Deletes temporary files older than a day |

## Testing

`Live.test(Counter)` mounts a component in a test, calls its actions and checks its HTML and state. [Live
tests](live-tests.md) covers it.

## Differences from Livewire

> [!NOTE]
> Livewire bundles Alpine.js; Live doesn't, but works beside it: a morph keeps an Alpine component's state (through
> `Alpine.cloneNode()`, as Livewire's does), and an Alpine `$dispatch` event reaches the Live components that listen for
> it. Live has no `wire:stream`, `#[Url]` query-string binding, `#[Reactive]`, `#[Modelable]`, form objects, JavaScript
> hooks (`Livewire.hook()`), `#[Validate]` attributes or `validateOnly()`, and `o:navigate` has no progress bar and no
> `@persist`. `temporaryUrl()` previews don't answer range requests, which Safari needs to play a `<video>`.
