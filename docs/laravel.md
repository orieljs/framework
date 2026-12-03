# Oriel for Laravel developers

Oriel follows Laravel's structure, names and docs, so most of what you know carries over: routes, controllers,
middleware, Eloquent, migrations, queues, mail and the rest work the way their Laravel pages say. This page gathers
what is different because Oriel is TypeScript, and what isn't in Oriel yet.

## On the first day

| In Laravel | In Oriel |
| --- | --- |
| Constructor injection: `__construct(AppleMusic $apple)` | `inject()` in a field: `readonly #apple = inject(AppleMusic)`, as [the container](container.md#injecting-with-inject) shows |
| `$request->user()` | `await request().user()`: finding the user is a database query, so it returns a promise |
| `Route::group(...)` | `Route.group()` returns a promise, settled when its callback has run: await it when the callback is `async` ([route groups](routing.md#route-groups)) |
| A route that returns `null` answers an empty 200 | It answers an empty 204, "No Content" ([responses](responses.md)) |
| `config([...])`, `app()->bind()` and `View::share()` in a request | Change it for every later and concurrent request, as the app answers them all from one process; in `local` they log a warning ([configuration](configuration.md#accessing-configuration-values)) |
| `now()` is a Carbon instance | `now()` is a `Date` ([helpers](helpers.md#now)) |
| `$post->author` | `post.getRelation('author')` after `with('author')` or `load('author')`, or `await post.author().first()` ([relationships](eloquent-relationships.md#relationship-methods-vs-reading-a-relation)) |
| Blade templates | TSX views, or a React, Vue, Svelte, Solid or Angular page through Inertia ([views](views.md)) |
| Livewire's `wire:` attributes | [Live](live.md)'s `o:` attributes: `o:click`, `o:model`, `o:navigate`… |

## Error names

Laravel's `*Exception` classes are `*Error` in Oriel, as JavaScript names its errors: `ModelNotFoundError`,
`AuthenticationError`, `AuthorizationError`, `TokenMismatchError`, `ThrottleRequestsError`, `NotFoundHttpError`,
`MethodNotAllowedHttpError`, `QueryError`, `InvalidUrlSignatureError`, `MassAssignmentError`, `RelationNotFoundError`,
`MaxAttemptsExceededError`, `BindingResolutionError`, `LockTimeoutError`, `DecryptError`, `MissingAppKeyError`,
`ItemNotFoundError` and `MultipleItemsFoundError`. Symfony's `RouteNotFoundException` is `RouteNotDefinedError`.

Three keep Laravel's names, since you throw them yourself: `ValidationException`, `HttpException` and
`HttpResponseException`. [Errors](errors.md) covers reporting and rendering them.

## Commands Oriel doesn't have

`node oriel list` shows the commands an app has ([console](console.md#available-commands)). Of the ones a Laravel deploy
script or a first week reaches for, these aren't there:

| Laravel | In Oriel |
| --- | --- |
| `optimize`, `config:cache`, `route:cache`, `view:cache`, `event:cache`, and their `:clear` | Nothing to cache: drop them from your deploy script. Oriel reads its config and routes as code when the app starts |
| `auth:clear-resets` | The token repository's `deleteExpired()`, in a scheduled task ([deleting expired tokens](passwords.md#deleting-expired-tokens)) |
| `vendor:publish` | Write the config file yourself: each package's page shows its keys |
| `make:component`, `make:exception`, `make:enum` | Write the file: a view component is a function in `resources/views/components`, an error a class that extends `Error`, an enum a TypeScript `enum` or a union |
| `db:show` | Your database's own client |
| `model:prune` | A [scheduled task](scheduling.md) that deletes the rows |
| `queue:prune-failed` | `queue:flush` empties the failed jobs; a scheduled query deletes old ones |

## New in alpha.16, as in Laravel

- [CORS](routing.md#cross-origin-resource-sharing-cors): `api/*` routes answer cross-origin requests, as in Laravel 11.
- [Maintenance mode](configuration.md#maintenance-mode): `down` and `up`.
- [Global options](console.md#global-options) on every command: `--env`, `--quiet`, `--no-interaction`, `--version`…
- [`cache:clear`](cache.md#removing-items-from-the-cache) and `cache:forget`.
- [Named rate limiters](routing.md#defining-rate-limiters): `RateLimiter.for()` and `throttle:<name>`.
- Form requests' [`prepareForValidation()`](validation.md#preparing-input-for-validation),
  [`after()` and `stopOnFirstFailure`](validation.md#additional-checks-and-stopping-early), and
  [`safe()`](validation.md#working-with-validated-input).
- [Jobs dispatched after the commit](queues.md#jobs-and-database-transactions), and
  [`DB.afterCommit()`](database.md#running-code-after-the-commit).
- The framework's events: [job events](queues.md#job-events), [mail events](mail.md#mail-events),
  [notification events](notifications.md#notification-events) and [scheduled task events](scheduling.md#events).
- [API resources](eloquent-resources.md): `JsonResource` and `ResourceCollection`.
- In the browser starter kits, [two-factor authentication](starter-kits.md#two-factor-authentication) and
  [password confirmation](authentication.md#password-confirmation).

## More differences

Each page names its own differences from Laravel in a note. The pages with the most are
[console](console.md), [validation](validation.md), [mail](mail.md), [helpers](helpers.md), [cache](cache.md),
[middleware](middleware.md), [Eloquent relationships](eloquent-relationships.md) and [database](database.md).
[Live](live.md#differences-from-livewire) lists how it differs from Livewire, and the
[upgrade guide](upgrade.md) what changed between Oriel's releases.
