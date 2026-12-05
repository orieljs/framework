# Eloquent: getting started

Each table of your database has a model, a class that reads its rows as objects, writes them back, and knows its
relations to the other tables. Oriel's models follow Laravel's Eloquent.

## Introduction

A model extends `Model`, and its class name gives its table: `Flight` reads and writes the `flights` table. A model
query takes every method of the [query builder](queries.md), and returns models:

```ts
const flights = await Flight.where('active', 1).orderBy('name').limit(10).get()
```

Before you start, set your database connection in `config/database.ts` (see [Getting started](database.md)).

## Generating model classes

`make:model` writes a model in `app/Models`:

```sh
node oriel make:model Flight
```

Its options write the model's other files too: a migration (`-m`), a factory (`-f`), a seeder (`-s`), a controller
(`-c`, a resource controller with `-r`, an API one with `--api`), form requests for it (`-R`), a policy (`--policy`),
or all of them (`-a`). Short options combine:

```sh
node oriel make:model Flight -mfs
```

### Inspecting models

`node oriel model:types` writes `types/models.d.ts`: each model's columns, read from your database, with their types, so
`flight.name` is a `string` and `Flight.where('nme', …)` is a type error. `migrate`, `migrate:fresh` and
`migrate:refresh` run it for you when they finish, outside production, in an app with a `types` folder, as a new app
has. It reads your tables, so run your migrations first. A model must be a named export of its file to get its types.
The file also lists each model's `hidden`, `visible` and `appends` names, which [Inertia page props](inertia.md)
follow, and `with()` and `load()` type their results with the relations they load.

With those types, a write is checked too: `create()`, `make()`, `fill()`, `forceFill()`, `update()`, `forceCreate()`,
`firstOrNew()`, `firstOrCreate()` and `updateOrCreate()` refuse a key that is neither a column nor a set mutator's
(`setHeadlineAttribute()` makes `headline` one), and a value of the wrong type, such as a list for a `string` column.
The first argument of `firstOrNew()`, `firstOrCreate()` and `updateOrCreate()`, a search, takes columns only.
A value Oriel turns into the column's type when it saves is accepted: a date as text or as Unix seconds, a number as text,
`0`, `1` or a boolean for a boolean column, a `Date` for a `timestamp` cast, an enum member for its value. On SQLite and
MySQL a boolean column is a `tinyint(1)` and reads back as `0` or `1`; the `bool` cast reads it as a boolean. A key known only when the app runs goes in a
`Record<string, unknown>`, and a validated field without a type rule, typed `unknown`, is accepted as it is. A model
without generated types takes any attributes, as before.

A date is accepted for a column typed as text (a date column without a cast), and an expression for any column:
`update({ votes: raw('votes + 1') })`. A validated field that isn't a column is refused, though `fill()` would drop it:
leave it out by name, so the write says what it keeps.

```ts title="app/Http/Controllers/PostController.ts"
import { request } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class PostController extends Controller {
  async store() {
    const { tags, ...attributes } = await request().validate({ title: 'required|string', body: 'required|string', tags: 'array' })
    const post = await Post.create(attributes)
    return { post, tags }
  }
}
```

A model's own methods are checked as its callers are: `this.update({ … })` and `this.load('comments')` inside `Post`
read `Post`'s generated types (the file gives each model a `$self`). A method that returns `this.load(…)` needs its
return type written, as TypeScript can't infer a type that depends on the method's own model. A generic helper's
model, `M extends Model`, takes any attributes and relations.

## Model conventions

A model's settings are fields of its class, most of them `protected override` fields:

```ts title="app/Models/Flight.ts"
import { Model } from '@orieljs/framework'

export class Flight extends Model {
  protected override table = 'my_flights'
}
```

### Table names

A model's table is the plural, in snake case, of its class name: `Flight` uses `flights`, and `AirTrafficController`
`air_traffic_controllers`. `table` names another.

### Primary keys

A model's primary key is `id`, an auto-incrementing integer. `primaryKey` names another column; a key that doesn't
increment sets `override incrementing = false` (a public field, as `timestamps` is), and a string key
`protected override keyType = 'string' as const`:

```ts
export class Flight extends Model {
  protected override primaryKey = 'flight_id'
}
```

#### UUID and ULID keys

The `HasUuids` mixin gives a model a UUID key in place of an integer, made when the model is created: a version 7 UUID,
which sorts by time, so the index stays compact. `HasUlids` gives a lower-case ULID:

```ts title="app/Models/Article.ts"
import { HasUuids, Model } from '@orieljs/framework'

export class Article extends HasUuids(Model) {}
```

Their tables need a `uuid('id')` or `ulid('id')` primary key column (see [Migrations](migrations.md)). A route
parameter or a `find()` with a malformed id finds nothing, without a query.

> [!NOTE]
> Laravel adds abilities to a model with traits (`use HasUuids;`). TypeScript classes have one parent, so Oriel's are
> mixins, functions that wrap the class you extend: `HasUuids(Model)`, and a new app's
> `HasApiTokens(Notifiable(Authorizable(AuthenticatableModel(Model))))`.

### Timestamps

A model sets `created_at` and `updated_at` when it is created and saved. `timestamps = false` turns this off, and the
static `CREATED_AT` and `UPDATED_AT` rename the columns, or turn one off with `null`:

```ts
export class Flight extends Model {
  override timestamps = false
}

export class Booking extends Model {
  static override UPDATED_AT = null
}
```

Timestamps are stored in UTC, to the second.

### Database connections

A model uses the default connection, unless `connection` names another:

```ts
export class Flight extends Model {
  protected override connection = 'pgsql'
}
```

### Default attribute values

`attributes` gives a new model's default values:

```ts
export class Flight extends Model {
  protected override attributes = { options: '[]', delayed: false }
}
```

### Attributes and their types

A model's attributes are its row's columns, read and written as properties: `flight.name`. Their types come from
`types/models.d.ts`. Without it, declare them yourself, with `declare`:

```ts
export class Flight extends Model {
  declare name: string
  declare delayed: boolean
}
```

> [!WARNING]
> Never give an attribute a class field, such as `name = ''` or `name!: string`: a field hides the attribute, so
> the model never reads or writes the column. `declare` adds only the type.

A column named like one of `Model`'s own members, such as `table`, `exists` or `update`, can't be read as a property:
read it with `getAttribute('update')`.

## Retrieving models

`all()` returns every row of the model's table, as models in a collection:

```ts
for (const flight of await Flight.all()) {
  console.log(flight.name)
}
```

#### Building queries

A query starts with a static method of the model, such as `where()`, and runs with `get()`:

```ts
const flights = await Flight.where('active', 1).orderBy('name').limit(10).get()
```

`Flight.query()` starts an empty one.

#### Refreshing models

`fresh()` reads the model again from the database and returns a new one, and `refresh()` reads it into the model
itself, its loaded relations included; a model loaded through a many-to-many relation keeps its `pivot` as it was, as
in Laravel:

```ts
const flight = await Flight.where('number', 'FR 900').firstOrFail()

const freshFlight = await flight.fresh()

await flight.refresh()
```

### Collections

`get()` and `all()` return an `EloquentCollection`, a [collection](collections.md) with methods for models (see
[Eloquent collections](eloquent-collections.md)). It is iterable:

```ts
const flights = await Flight.where('destination', 'Paris').get()

const names = flights.map((flight) => flight.name).all()
```

### Chunking results

`chunk()` reads a large table a part at a time, ordered by the key, and `chunkById()` pages by the key, for a function
that changes the rows:

```ts
await Flight.chunk(200, async (flights) => {
  for (const flight of flights) {
    // ...
  }
})
```

### Streaming results lazily

`lazy()` returns a lazy collection, which reads the rows a part at a time as you go through it:

```ts
for await (const flight of Flight.lazy()) {
  // ...
}
```

## Retrieving single models / aggregates

`find()` returns the model with that key, and `first()` the first of a query, or `undefined`:

```ts
const flight = await Flight.find(1)

const active = await Flight.where('active', 1).first()

const first = await Flight.firstWhere('active', 1)
```

Given an array of keys, `find()` returns the models it found, as a collection:

```ts
const flights = await Flight.find([1, 2, 3])
```

A key typed `unknown`, such as a request's input, may be an array when the request runs (`?id[]=1`), so `find()` and
`findOrFail()` given one are typed as a model or a collection. Pass a key of a known type, `String(id)` for one, or
check the result:

```ts
const flight = await Flight.find(String(request().input('id')))
```

#### Not found exceptions

`findOrFail()` and `firstOrFail()` throw a `ModelNotFoundError` when there is no model. Uncaught, it answers 404:

```ts
const flight = await Flight.findOrFail(1)

const flightOver = await Flight.where('legs', '>', 3).firstOrFail()
```

### Retrieving or creating models

`firstOrCreate()` finds the model that matches its first argument (a search, so its keys are columns: a set mutator's
goes in the second), or creates it with both arguments. `firstOrNew()`
does the same, but leaves the new model unsaved:

```ts
const flight = await Flight.firstOrCreate({ name: 'London to Paris' }, { delayed: 1, arrival_time: '11:30' })

const unsaved = await Flight.firstOrNew({ name: 'London to Paris' })
```

### Retrieving aggregates

```ts
const count = await Flight.where('active', 1).count()

const max = await Flight.where('active', 1).max('price')
```

## Inserting and updating models

### Inserts

`create()` saves a new model, with the attributes you give, and returns it:

```ts title="app/Http/Controllers/FlightController.ts"
import { redirect, request } from '@orieljs/framework'
import { Flight } from '../../Models/Flight'
import { Controller } from './Controller'

export class FlightController extends Controller {
  /** Store a new flight in the database. */
  async store() {
    // Validate the request...

    await Flight.create({ name: request().string('name').toString() })

    return redirect('/flights')
  }
}
```

`make()` builds the model without saving it, and `save()` saves it:

```ts
const flight = Flight.make({ name: 'London to Paris' })

await flight.save()
```

> [!NOTE]
> Laravel builds a model with `new Flight(['name' => …])`. An Oriel model's constructor takes nothing: use
> `Flight.make()` or `Flight.create()`.

### Updates

`save()` saves a model you changed. Only the changed attributes are written, and `updated_at` is set:

```ts
const flight = await Flight.findOrFail(1)

flight.name = 'Paris to London'

await flight.save()
```

`update()` sets attributes and saves, on a model or on every row a query matches:

```ts
declare const flight: Flight
// ---cut---
await flight.update({ delayed: 1 })

await Flight.where('active', 1).where('destination', 'San Diego').update({ delayed: 1 })
```

A query's `update()` writes the rows directly: their models aren't read, and their events don't fire. A number or a
`Date` written to a date-cast column is stored as a save would store it (a number is Unix seconds); a string goes to the
database as given, for it to read. The model's other casts, `hashed` included, aren't applied.

`updateOrCreate()` updates the model that matches its first argument, or creates one:

```ts
const flight = await Flight.updateOrCreate({ departure: 'Oakland', destination: 'San Diego' }, { price: 99, discounted: 1 })
```

#### Examining attribute changes

`isDirty()` tells you whether a model, or an attribute, changed since it was read, and `isClean()` the opposite.
`wasChanged()` tells you whether the last `save()` changed it, and `getOriginal()` gives the values as they were read:

```ts
const user = await User.create({ name: 'Taylor', email: 'taylor@example.com', password: '' })

user.name = 'Painter'

user.isDirty() // true
user.isDirty('name') // true
user.isDirty('email') // false
user.getOriginal('name') // 'Taylor'

await user.save()

user.wasChanged('name') // true
```

### Mass assignment

`create()`, `make()`, `update()` and `fill()` set only the attributes listed in the model's `fillable`, so a request
can't set a column you didn't mean it to, such as `is_admin`:

```ts
export class Flight extends Model {
  protected override fillable = ['name']
}
```

Other attributes are left out without an error. A model with neither `fillable` nor a `guarded` of its own takes none,
and `create()` with attributes throws a `MassAssignmentError`. `guarded` lists the attributes that can't be set, in
place of `fillable`; `guarded = []` lets every attribute through.

`forceFill()` and `forceCreate()` set every attribute you give, and `Model.unguarded()` runs a function with the check
off, as your seeders do.

### Upserts

`upsert()` on a query inserts the rows, and updates those that exist, as on the [query builder](queries.md#upserts).

## Deleting models

`delete()` deletes a model:

```ts
const flight = await Flight.findOrFail(1)

await flight.delete()
```

`destroy()` deletes by key. It reads each model and deletes it, so their events fire:

```ts
await Flight.destroy(1)

await Flight.destroy(1, 2, 3)
```

A query's `delete()` deletes the rows directly, without events:

```ts
const deleted = await Flight.where('active', 0).delete()
```

### Soft deleting

A soft-deleted model stays in its table, with a `deleted_at` date, and queries leave it out. Turn it on with
`softDeletes = true`, and give the table a `deleted_at` column with `table.softDeletes()` in a migration:

```ts title="app/Models/Flight.ts"
import { Model } from '@orieljs/framework'

export class Flight extends Model {
  protected override softDeletes = true
}
```

`delete()` then sets `deleted_at`, `trashed()` tells you whether a model is soft-deleted, `restore()` brings it back,
and `forceDelete()` deletes it for good:

```ts
const flight = await Flight.findOrFail(1)

await flight.delete()

if (flight.trashed()) {
  await flight.restore()
}

await flight.forceDelete()
```

> [!NOTE]
> Laravel's soft deletes are a trait, `SoftDeletes`. Oriel's are a setting of the model, `softDeletes = true`.

### Querying soft deleted models

`withTrashed()` includes soft-deleted models in a query, and `onlyTrashed()` returns only them:

```ts
const flights = await Flight.withTrashed().where('account_id', 1).get()

const trashed = await Flight.onlyTrashed().get()
```

> [!NOTE]
> Laravel's prunable models (`Prunable`, `model:prune`) and `replicate()` aren't in Oriel.

## Query scopes

### Global scopes

A global scope adds a condition to every query of a model. Add one in the model's static `booted()`, with a name and
a function, or with a class that has an `apply()` method:

```ts title="app/Models/Flight.ts"
import { Model } from '@orieljs/framework'

export class Flight extends Model {
  static override booted(): void {
    this.addGlobalScope('active', (query) => {
      query.where('active', 1)
    })
  }
}
```

`withoutGlobalScope('active')` leaves one out of a query, and `withoutGlobalScopes()` all of them:

```ts
const flights = await Flight.withoutGlobalScope('active').get()
```

### Local scopes

A local scope is a static method whose name starts with `scope`. It receives the query, and the rest of the
arguments:

```ts title="app/Models/Post.ts"
import { Model, type Builder } from '@orieljs/framework'

export class Post extends Model {
  static scopePublished(query: Builder<Post>) {
    return query.whereNotNull('published_at')
  }
}
```

Call it without the prefix, on the model or on a query:

```ts
const posts = await Post.published().orderBy('created_at').get()

const recent = await Post.where('author_id', 1).published().get()
```

`model:types` adds the scopes to the model's types, so `Post.published()` is typed.

## Comparing models

`is()` tells you whether two models are the same row: the same key, table and connection. `isNot()` is its
opposite:

```ts
declare const post: Post
declare const another: Post
// ---cut---
if (post.is(another)) {
  // ...
}
```

## Events

Models dispatch events as they are created, updated, saved, deleted and restored, which you can listen for with
closures or observers: see [Observers](eloquent-observers.md).
