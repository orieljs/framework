# Eloquent: relationships

Tables relate to each other: a post has comments, a user has roles. Define each relation once, as a method of your
model, then query it, load it with its parent, and write through it.

## Introduction

A relation is a method of your model that returns the relation, such as `this.hasMany(Comment)`. Calling it gives a
query of the related models, with every [query builder](queries.md) method, already limited to this model's:

```ts
declare const post: Post
// ---cut---
const comments = await post.comments().where('votes', '>', 5).get()
```

To have a relation's models with their parent, load it: `Post.with('comments')` (see [Eager loading](#eager-loading)).

## Defining relationships

### One to one / has one

A user has one phone. `hasOne()` takes the related model, and finds it by a `user_id` column on its table:

```ts title="app/Models/User.ts"
import { Model } from '@orieljs/framework'
import { Phone } from './Phone'

export class User extends Model {
  /** Get the phone associated with the user. */
  phone() {
    return this.hasOne(Phone)
  }
}
```

The foreign key is the model's name in snake case with `_id`. Give another as the second argument, and the column it
matches on this model, `id` unless you say, as the third: `this.hasOne(Phone, 'foreign_key', 'local_key')`.

#### Defining the inverse of the relationship

The phone belongs to its user. `belongsTo()` reads the phone's `user_id`, named after the related model:

```ts title="app/Models/Phone.ts"
import { Model } from '@orieljs/framework'
import { User } from './User'

export class Phone extends Model {
  /** Get the user that owns the phone. */
  user() {
    return this.belongsTo(User)
  }
}
```

`this.belongsTo(User, 'foreign_key', 'owner_key')` names the columns yourself.

> [!NOTE]
> Laravel names the foreign key after the method that calls `belongsTo()`, so an `author()` relation reads
> `author_id`. JavaScript can't see the calling method, so Oriel names it after the related model: an
> `author() { return this.belongsTo(User) }` reads `user_id`. Give the key: `this.belongsTo(User, 'author_id')`.

### One to many / has many

A post has many comments. `hasMany()` finds them by their `post_id`:

```ts title="app/Models/Post.ts"
import { Model } from '@orieljs/framework'
import { Comment } from './Comment'

export class Post extends Model {
  /** Get the comments for the blog post. */
  comments() {
    return this.hasMany(Comment)
  }
}
```

```ts
const post = await Post.findOrFail(1)

const comments = await post.comments().get()

const comment = await post.comments().where('body', 'like', '%Oriel%').first()
```

#### One to many (inverse) / belongs to

```ts title="app/Models/Comment.ts"
import { Model } from '@orieljs/framework'
import { Post } from './Post'

export class Comment extends Model {
  /** Get the post that owns the comment. */
  post() {
    return this.belongsTo(Post)
  }
}
```

```ts
const comment = await Comment.findOrFail(1)

const post = await comment.post().first()
```

#### Automatically hydrating parent models on children

Loading a post's comments, then each comment's post, would query the post again for every comment. `chaperone()` on
the relation sets each loaded comment's `post` to the post it was loaded with, with no query:

```ts title="app/Models/Post.ts"
import { Model } from '@orieljs/framework'
import { Comment } from './Comment'

export class Post extends Model {
  comments() {
    return this.hasMany(Comment).chaperone()
  }
}
```

### Has many through

A has-many-through relation reaches models through another one. A project has environments, and each environment has
deployments, so a project's deployments are reached through its environments:

```ts title="app/Models/Project.ts"
// @filename: app/Models/Environment.ts
import { Model } from '@orieljs/framework'
export class Environment extends Model {}
// @filename: app/Models/Deployment.ts
import { Model } from '@orieljs/framework'
export class Deployment extends Model {}
// ---cut---
import { Model } from '@orieljs/framework'
import { Deployment } from './Deployment'
import { Environment } from './Environment'

export class Project extends Model {
  /** Get all of the deployments for the project. */
  deployments() {
    return this.hasManyThrough(Deployment, Environment)
  }
}
```

The keys are `project_id` on `environments` and `environment_id` on `deployments`; the next arguments name others.

The models may share a table. A user's followings reach users through a `follows` table, a person's grandchildren reach
people through people, and `has()`, `withCount()` and eager loads read each table a query names twice under an alias of
its own:

```ts title="app/Models/Person.ts"
import { Model } from '@orieljs/framework'

export class Person extends Model {
  /** The children of this person's children. */
  grandchildren() {
    return this.hasManyThrough(Person, Person, 'parent_id', 'parent_id')
  }
}
```

Laravel doesn't alias a through table that is the related one, so this grandchildren relation is Oriel's own.

## Many to many relationships

A user has many roles, and a role belongs to many users. The two tables meet in a third, the pivot table, named after
both models in alphabetical order: `role_user`, with `user_id` and `role_id`.

```ts title="app/Models/User.ts"
import { Model } from '@orieljs/framework'
import { Role } from './Role'

export class User extends Model {
  /** The roles that belong to the user. */
  roles() {
    return this.belongsToMany(Role)
  }
}
```

The role's side is the same: `this.belongsToMany(User)`. The next arguments name the pivot table and its keys:
`this.belongsToMany(Role, 'role_user', 'user_id', 'role_id')`.

```ts
declare const user: User
// ---cut---
const roles = await user.roles().orderBy('name').get()
```

### Retrieving intermediate table columns

Each model a many-to-many query returns has a `pivot`, a model with its pivot row's keys. `withPivot()` adds other
columns of the pivot table, and `withTimestamps()` its `created_at` and `updated_at`, which `attach()` then sets:

```ts title="app/Models/User.ts"
import { Model } from '@orieljs/framework'
import { Role } from './Role'

export class User extends Model {
  roles() {
    return this.belongsToMany(Role).withPivot('active', 'created_by').withTimestamps()
  }
}
```

```ts
declare const user: User
// ---cut---
for (const role of await user.roles().get()) {
  console.log(role.pivot?.getAttribute('created_at'))
}
```

### Filtering queries via intermediate table columns

`wherePivot()` and `wherePivotIn()` filter by the pivot table's columns:

```ts
declare const user: User
// ---cut---
const active = await user.roles().wherePivot('active', 1).get()

const some = await user.roles().wherePivotIn('priority', [1, 2]).get()
```

> [!NOTE]
> Laravel's custom pivot models (`using()`), `as()` and `wherePivotBetween()` and its kin aren't in Oriel.

## Polymorphic relationships

A polymorphic relation lets a model belong to more than one kind of model. An image can belong to a user or to a
post: its `imageable_id` holds the owner's key, and `imageable_type` the owner's kind.

### One to one (polymorphic)

```ts title="app/Models/Image.ts"
import { Model } from '@orieljs/framework'

export class Image extends Model {
  /** Get the parent imageable model (user or post). */
  imageable() {
    return this.morphTo('imageable')
  }
}
```

```ts title="app/Models/Post.ts"
import { Model } from '@orieljs/framework'
import { Image } from './Image'

export class Post extends Model {
  /** Get the post's image. */
  image() {
    return this.morphOne(Image, 'imageable')
  }
}
```

The table needs the two columns, which `table.morphs('imageable')` adds in a migration. `morphTo()` takes the relation's
name, from which the columns are named. The name is required: Laravel reads it from the method that calls `morphTo()`,
which JavaScript can't see.

```ts
const post = await Post.findOrFail(1)

const image = await post.image().first()

const owner = await (await Image.findOrFail(1)).imageable().first()
```

### One to many (polymorphic)

`morphMany()` gives a model many of them: `this.morphMany(Comment, 'commentable')`.

### Custom polymorphic types

The `_type` column holds the owner's class name, `Post`, unless you map names to models. A map keeps your data from
depending on your class names:

```ts title="app/Providers/AppServiceProvider.ts"
import { Relation, ServiceProvider } from '@orieljs/framework'
import { Post } from '../Models/Post'
import { User } from '../Models/User'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    Relation.morphMap({ post: Post, user: User })
  }
}
```

> [!NOTE]
> Laravel's many-to-many polymorphic relations (`morphToMany()`, `morphedByMany()`), `hasOneThrough()`, the
> "one of many" relations (`latestOfMany()`) and default models (`withDefault()`) aren't in Oriel.

## Querying relations

### Relationship methods vs. reading a relation

In Laravel, `$post->comments` reads a relation as a property. In Oriel, `post.comments` is the relation method
itself, as it is on any class, so reading through it, `post.author.name`, gives you a property of the function, with
no error. Read a relation one of two ways:

- **Query it:** call the method, and run the query: `await post.author().first()`, or
  `await post.comments().get()`.
- **Load it first, then read it:** `Post.with('author')` or `post.load('author')`, then `post.getRelation('author')`,
  typed from the method: a `User` or `null` for a belongs-to, a collection for a has-many.

```ts
const post = await Post.with('author').findOrFail(1)

const author = post.getRelation('author') // User | null

const comments = await post.comments().get()
```

`getRelation()` on a relation that isn't loaded throws a `RelationNotLoadedError`, which says how to load it.

> [!WARNING]
> Outside production, reading a property of a relation method, `post.author.name`, prints a warning once, with how
> to read the relation. `Model.warnOnRelationPropertyAccess(false)`, in a service provider's `boot()`, turns the
> warning off.

### Querying relationship existence

`has()` limits a query to the models that have related models, at least one or as many as you say. A dotted name
reaches through relations:

```ts
const posts = await Post.has('comments').get()

const popular = await Post.has('comments', '>=', 3).get()

const writers = await User.has('posts.comments').get()
```

`whereHas()` adds conditions on the related models:

```ts
const posts = await Post.whereHas('comments', (query) => {
  query.where('body', 'like', 'code%')
}).get()
```

`orHas()` and `orWhereHas()` join with `or`.

### Querying relationship absence

`doesntHave()` and `whereDoesntHave()` are their opposites:

```ts
const quiet = await Post.doesntHave('comments').get()

const clean = await Post.whereDoesntHave('comments', (query) => {
  query.where('body', 'like', 'spam%')
}).get()
```

A dotted name reaches through relations as `has()`'s does, and means its opposite: `User.doesntHave('posts.comments')`
gives the users with no post that has comments. A `whereDoesntHave()` callback constrains the last relation.

`has()` and its kin don't work on a `morphTo()` relation, whose related table isn't known in advance.

## Aggregating related models

### Counting related models

`withCount()` adds a `<relation>_count` attribute with the number of related models, without loading them:

```ts
const posts = await Post.withCount('comments').get()

for (const post of posts) {
  console.log(post.getAttribute('comments_count'))
}
```

`as` names the attribute, and an object gives each count its conditions:

```ts
const posts = await Post.withCount('comments as comment_total')
  .withCount({ 'comments as popular_count': (query) => query.where('votes', '>', 5) })
  .get()
```

#### Deferred count loading

`loadCount()` counts on a model you already have:

```ts
const post = await Post.findOrFail(1)

await post.loadCount('comments')
```

### Other aggregate functions

`withSum()`, `withAvg()`, `withMin()` and `withMax()` add `<relation>_<function>_<column>`, and `withExists()` adds
`<relation>_exists`:

```ts
const posts = await Post.withSum('comments', 'votes').withExists('comments').get()

for (const post of posts) {
  console.log(post.getAttribute('comments_sum_votes'), post.getAttribute('comments_exists'))
}
```

`loadSum()`, `loadAvg()`, `loadMin()`, `loadMax()` and `loadExists()` add them to a model you have.

## Eager loading

Reading the author of each of 25 posts, one at a time, runs 26 queries: one for the posts, then one per author.
`with()` loads the authors of all of them in one more query:

```ts
const posts = await Post.with('author').get()

for (const post of posts) {
  console.log(post.getRelation('author')?.name)
}
```

With `types/models.d.ts` (see [Inspecting models](eloquent.md#inspecting-models)), relation names are checked:
`with()`, `load()`, `loadMissing()`, `has()`, `whereHas()` and their kin take a relation of the model, or a path such as
`'comments.author'` (each segment a relation of the model before it, three deep), and `withCount()` and the other
aggregates a relation, optionally `'comments as approved_count'`. A name that is a typo, an accessor or one of
`Model`'s methods is a type error; a name held in a `string` is accepted, as every name is on a model without generated
types.

#### Eager loading multiple relationships

```ts
const posts = await Post.with('author', 'comments').get()
```

#### Nested eager loading

A dotted name loads a relation of a relation:

```ts
const posts = await Post.with('comments.post').get()
```

#### Eager loading specific columns

```ts
const posts = await Post.with('author:id,name').get()
```

List the key the relation matches on, here `id`, or the models can't be matched to their parents.

#### Eager loading by default

`with` on the model loads its relations for every query, and `withCount` counts them:

```ts
export class Post extends Model {
  protected override with = ['author']
}
```

`without()` leaves a default relation out of one query.

### Constraining eager loads

Give `with()` an object to add conditions to a relation's query:

```ts
const posts = await Post.with({ comments: (query) => query.where('body', 'like', '%code%') }).get()
```

A `limit()` or `offset()` there applies to each model, as in Laravel 11: each post below gets its own three latest
comments. It works for `hasOne`, `hasMany`, their morph forms, `belongsToMany` and `hasManyThrough`, with the window
functions of SQLite 3.25+, MySQL 8 and PostgreSQL.

```ts
const posts = await Post.with({ comments: (query) => query.latest().limit(3) }).get()
```

### Lazy eager loading

`load()` loads relations on a model you already have, and `loadMissing()` loads only those that aren't loaded yet:

```ts
const post = await Post.findOrFail(1)

if (post.getAttribute('author_id') !== null) {
  await post.load('author', 'comments')
}

await post.loadMissing('comments')
```

> [!NOTE]
> Laravel's `preventLazyLoading()` isn't in Oriel: since a relation is read only once loaded, or by running its query,
> nothing loads behind your back.

## Inserting and updating related models

### The `save` method

`save()` on a has-many relation sets the model's foreign key and saves it, and `saveMany()` does it for several:

```ts
const comment = Comment.make({ body: 'A new comment.' })

const post = await Post.findOrFail(1)

await post.comments().save(comment)

await post.comments().saveMany([Comment.make({ body: 'Another new comment.' }), Comment.make({ body: 'Another.' })])
```

### The `create` method

`create()` makes the related model with the foreign key set and saves it, and `createMany()` makes several, returned
in an Eloquent collection:

```ts
const post = await Post.findOrFail(1)

const comment = await post.comments().create({ body: 'A new comment.' })

await post.comments().createMany([{ body: 'A new comment.' }, { body: 'Another new comment.' }])
```

### Belongs to relationships

`associate()` sets a model's foreign key to its new parent, and `dissociate()` clears it. Save the model after:

```ts
const user = await User.findOrFail(10)
const phone = await Phone.findOrFail(1)

phone.user().associate(user)
await phone.save()

phone.user().dissociate()
await phone.save()
```

`associate()` also loads the parent under the relation's name (`phone.user()` loads `user`, `post.author()` loads
`author`). `belongsTo()` takes that name from the method that calls it. A method that calls another of the model's own
methods before `belongsTo()` names the relation in its fourth argument: `this.belongsTo(User, this.authorColumn(), 'id',
'author')`. A `belongsTo()` called outside a relation method is named after the related model (`user`).

### Many to many relationships

#### Attaching / detaching

`attach()` adds a row to the pivot table, with any extra pivot columns, and `detach()` removes one, several, or every
row of this model:

```ts
const user = await User.findOrFail(1)

await user.roles().attach(1, { expires: new Date('2026-12-31') })

await user.roles().detach(1)

await user.roles().detach()
```

#### Syncing associations

`sync()` leaves exactly the ids you give attached, adding and removing rows, and returns what it changed.
`syncWithoutDetaching()` only adds, and `toggle()` attaches the ids that aren't attached and detaches those that are:

```ts
declare const user: User
// ---cut---
const changes = await user.roles().sync([1, 2, 3]) // { attached: [...], detached: [...], updated: [...] }

await user.roles().syncWithoutDetaching([1, 2, 3])

await user.roles().toggle([1, 2, 3])
```

#### Updating a record on the intermediate table

```ts
declare const user: User
// ---cut---
await user.roles().updateExistingPivot(1, { active: false })
```

> [!NOTE]
> Laravel's `touches`, which updates a parent's `updated_at` when a child changes, isn't in Oriel: `touch()` the parent
> yourself.

## Serializing relations

A model's `toArray()` and its JSON include the relations it has loaded, under their names in snake case
(`blogPosts` as `blog_posts`), as their models' own arrays. A relation that isn't loaded isn't there.
