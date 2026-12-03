# Eloquent: API resources

An API resource sits between your models and the JSON your API answers with: it picks the keys, renames them, adds
relations when they're loaded, and wraps the whole in `data`, as Laravel's resources do.

## Generating resources

`make:resource` writes a resource class in `app/Http/Resources`. A name ending in `Collection`, or `--collection`,
writes a resource collection instead:

```sh
node oriel make:resource UserResource
node oriel make:resource UserCollection
```

## Concept overview

A resource extends `JsonResource` and returns its JSON from `toArray()`. The model is `this.resource`:

```ts title="app/Http/Resources/UserResource.ts"
import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { User } from '../../Models/User'

export class UserResource extends JsonResource<User> {
  /** Transform the resource into an array. */
  override toArray(_request: HttpRequest) {
    return {
      id: this.resource.id,
      name: this.resource.name,
      email: this.resource.email,
      created_at: this.resource.created_at,
      updated_at: this.resource.updated_at,
    }
  }
}
```

A route or a controller returns the resource, and the response is its JSON, in a `data` key:

```ts title="routes/api.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { Route } from '@orieljs/framework'
import { UserResource } from '../app/Http/Resources/UserResource'
import { User } from '../app/Models/User'

Route.get('/users/{id}', async (id: string) => UserResource.make(await User.findOrFail(id)))
```

Dates come out as a model's do (`2026-01-02T03:04:05.000000Z`), and a resource created during the request answers
`201`.

> [!NOTE]
> Laravel's resources forward properties to the model, so `$this->name` reads it. TypeScript can't type that, so
> Oriel's resources read `this.resource.name`.

> [!NOTE]
> `toArray()` is synchronous, as Laravel's: load what it needs before you return the resource. Outside a request (a
> command, a job), it gets a request for your `APP_URL`, as Laravel's console request.

### Resource collections

`collection()` makes a collection of resources from a list, a collection or a paginator:

```ts title="routes/api.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { Route } from '@orieljs/framework'
import { UserResource } from '../app/Http/Resources/UserResource'
import { User } from '../app/Models/User'

Route.get('/users', async () => UserResource.collection(await User.all()))
```

A collection of its own extends `ResourceCollection` and names the resource of its items in `collects`:

```ts title="app/Http/Resources/UserCollection.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { ResourceCollection } from '@orieljs/framework'
import { UserResource } from './UserResource'

export class UserCollection extends ResourceCollection<UserResource> {
  override collects = UserResource
}
```

> [!NOTE]
> Laravel guesses `$collects` from the collection's name (`UserCollection` collects `UserResource`). Oriel's
> `collects` is an instance field you set; without it, each item keeps its own JSON.

## Writing resources

### Relationships

A relation goes in through its own resource. `whenLoaded()` gives the relation when it was loaded, with `with()` or
`load()`, and leaves the key out otherwise, so a resource never runs a query of its own:

```ts title="app/Http/Resources/PostResource.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { Post } from '../../Models/Post'
import { UserResource } from './UserResource'

export class PostResource extends JsonResource<Post> {
  override toArray(_request: HttpRequest) {
    return {
      id: this.resource.id,
      title: this.resource.title,
      author: UserResource.make(this.whenLoaded('author')),
      author_name: this.whenLoaded('author', (author) => author.name),
    }
  }
}
```

`PostResource.collection(this.whenLoaded('comments'))` does the same for a list. With a function, `whenLoaded()` gives
what the function returns for the loaded models, and `null` for a relation that loaded nothing.

### Data wrapping

The JSON goes in a `data` key. `withoutWrapping()` leaves it bare, for every resource when you call it on
`JsonResource`, in a service provider's `boot()`:

```ts title="app/Providers/AppServiceProvider.ts"
import { JsonResource, ServiceProvider } from '@orieljs/framework'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    JsonResource.withoutWrapping()
  }
}
```

`wrap('item')` names another key. A body that has keys beside the data (pagination, `additional()`) keeps the `data`
key anyway, and a `toArray()` that returns the wrapper key itself isn't wrapped twice.

> [!NOTE]
> Laravel's wrapper is the static `$wrap`. A class can't have a property and a method of one name in TypeScript, so
> Oriel's is the static `wrapper`, which `wrap()` and `withoutWrapping()` set on the class they're called on.

### Pagination

A collection of a paginator answers Laravel's `links` and `meta` beside its data:

```ts title="routes/api.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { Route } from '@orieljs/framework'
import { UserResource } from '../app/Http/Resources/UserResource'
import { User } from '../app/Models/User'

Route.get('/users', async () => UserResource.collection(await User.query().paginate()))
```

`links` has `first`, `last`, `prev` and `next`; `meta` has the paginator's other keys (`current_page`, `total`, …).
`simplePaginate()` and `cursorPaginate()` give theirs.

### Conditional attributes

`when()` adds a key only when its condition holds; given a function, it calls it then. A third argument is the value
otherwise. `mergeWhen()` adds several keys at once, spread into the object:

```ts title="app/Http/Resources/UserResource.ts"
import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { User } from '../../Models/User'

export class UserResource extends JsonResource<User> {
  override toArray(request: HttpRequest) {
    const admin = request.boolean('admin')
    return {
      id: this.resource.id,
      name: this.resource.name,
      secret: this.when(admin, 'secret-value'),
      verified: this.when(this.resource.email_verified_at !== null, true, false),
      ...this.mergeWhen(admin, { email: this.resource.email, created_at: this.resource.created_at }),
    }
  }
}
```

> [!NOTE]
> Laravel's `mergeWhen()` returns a value its filter merges. Oriel's returns the keys, or none, for an object spread.

### Conditional relationship counts

`whenCounted('posts')` gives `posts_count` when `withCount('posts')` or `loadCount('posts')` set it, and leaves the
key out otherwise. A name that already ends in `_count`, such as an alias (`withCount('comments as approved_count')`,
then `whenCounted('approved_count')`), is used as it is.

### Adding meta data

`additional()` adds keys beside the data for one response, and a `with()` of the resource's own for every one:

```ts title="routes/api.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { Route } from '@orieljs/framework'
import { UserResource } from '../app/Http/Resources/UserResource'
import { User } from '../app/Models/User'

Route.get('/users/{id}', async (id: string) => UserResource.make(await User.findOrFail(id)).additional({ meta: { key: 'value' } }))
```

## Resource responses

`response()` gives the response to change, and `withResponse()` in the resource changes every one:

```ts title="routes/api.ts"
// @filename: app/Http/Resources/UserResource.ts
import { JsonResource } from '@orieljs/framework'
import type { User } from '../../Models/User'
export class UserResource extends JsonResource<User> {}
// ---cut---
import { Route } from '@orieljs/framework'
import { UserResource } from '../app/Http/Resources/UserResource'
import { User } from '../app/Models/User'

Route.get('/users/{id}', async (id: string) => UserResource.make(await User.findOrFail(id)).response().setStatusCode(202).header('X-Value', 'True'))
```

## Resources in Inertia pages

A resource given as a page prop arrives as its response body, as inertia-laravel sends it: `{ data }`, and `links`
and `meta` over a paginator. Its type in the page is the body, typed from `toArray()`.

> [!NOTE]
> The page types assume the `data` key; `withoutWrapping()` changes the JSON when the app runs, not the types.

> [!NOTE]
> Not in Oriel yet: `whenHas()`, `whenNotNull()`, `whenAggregated()`, `whenPivotLoaded()`, `merge()`, `unless()`,
> `preserveKeys` and `paginationInformation()`.
