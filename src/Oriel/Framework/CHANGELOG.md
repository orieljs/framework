# @orieljs/framework

## 0.1.0-alpha.5

### Minor Changes

- Stored notifications become a relation, `ShouldQueue` works at run time, uploads are checked and stored by what their bytes show, controllers get `authorize()` and users `can()`, Live re-checks `can` on every update and paginates, `/up` runs health checks, and `npm create @orieljs` creates an app.

  **Breaking changes**

  - **Notifications are a relation.** Stored notifications are a relation over the new `DatabaseNotification` model. `user.notifications()`, `unreadNotifications()` and `readNotifications()` return queries, not arrays: `await user.notifications().get()`, `.paginate()`, `.count()`, `.update({ read_at: new Date() })`. The fields are snake_case (`readAt` → `read_at`, `createdAt` → `created_at`, `updatedAt` → `updated_at`). `markAsRead()` and `markAsUnread()` are on the model and on the collection. `fetchNotifications` and the `DatabaseNotificationRecord` type are removed.
  - **`Notifiable` needs a model.** `Notifiable` (from `@orieljs/framework`) now needs a model base class. A notifiable that isn't a model uses `RoutesNotifications`, or `Notification.route()`. `@orieljs/notifications` exports `RoutesNotifications` instead of `Notifiable`, and no longer exports `fetchNotifications`, `DatabaseNotificationRecord` or `parseStoredDate`.
  - **Where notifications are stored.** The database channel now writes on the model's own connection, and stores `notifiable_type` as the model's morph class (its morph map alias). Under alpha.4, every row went to the default connection with the class name. So a model with its own connection, or one under a morph map, won't see its old rows until they are moved or re-keyed: `update notifications set notifiable_type = '<alias>' where notifiable_type = '<Class>'`.
  - **`FakeFile` contents (tests).**
    - `FakeFile.create()` files start with their type's leading bytes and are never empty: the smallest is 1 byte, an SVG fake 42 bytes and an XML fake 22.
    - Names ending in bmp, avif, xml, htm, md, tsv and text get typed contents. `mimes` judges formats with no leading bytes (docx, zip, …) by the name.
    - `FakeFile.image()` writes the format its name asks for (a `.jpg` fake is a real JPEG; `.avif` gives a JPEG).
  - **How uploads are named.**
    - An uploaded file's `extension()`, `hashName()` and `store()` name follow the type read from its bytes, not the type the browser sent. A PNG sent as `text/html` is stored as `.png`.
    - Text with no plain extension (`README`) is stored as `.txt`.
    - Unknown bytes are stored with no extension when their claim names a type a browser renders or runs (html, svg, xml, js, rss, atom, mathml, …), or when the claim is not a plain extension.
    - A `FormUploadedFile` built with `new` keeps a client-based extension only when it is plain.
  - **The type a disk records for an upload.**
    - The S3 disk's `putFile()` and `putFileAs()` send the upload's own type (from its `extension()`) as the Content-Type. They never send the client's MIME type or the stored name's type. An upload of no known type is sent with none, so it is served as binary.
    - S3's `put()` sends the path's type when no `mimeType` is given.
    - `Storage.fake()` records types the same way, so its `mimeType()` no longer returns the client's type.
  - **`image` reads the file.** It accepts JPEG, PNG, GIF, WebP, AVIF and BMP by their bytes. SVG is rejected unless the rule is written `image:allow_svg`. The client's MIME type and file name no longer count.
  - **`mimes` uses the detected type.** A PNG named `photo.jpg` fails `mimes:jpg`. Formats Oriel can't read by their bytes are still judged by the file's extension, so text named `.docx` passes `mimes:docx`. UTF-16 text reads as unknown bytes and fails `mimes:txt` and `mimes:csv`. A Markdown file that starts with `<!--` reads as HTML.
  - **`ShouldQueue` needs the marker.** A class must declare `readonly shouldQueue = true`. Every class that has it is queued: jobs, listeners, mailables, notifications and scheduled jobs. `Queueable` jobs already have it. `make:notification` and `make:mail` now generate queued classes, so run `node oriel queue:work`.
  - **Paginator labels.** The length-aware paginator's link labels are plain text, `« Previous` and `Next »`, instead of the `&laquo; Previous` and `Next &raquo;` entities.
  - **`when()` with a function.** The query builder's `when()` (and the new `unless()`) now call a function value with the query and use the result as the condition. Alpha.4 passed the function itself as the value. Truthiness is JavaScript's, so `'0'` and `[]` are truthy.
  - **Live re-checks `can`.** Each Live update re-runs the page route's `can:` middleware (Livewire's persistent middleware), with the route's parameters bound again. `PERSISTENT_MIDDLEWARE` and `live.persistent_middleware` now include `can`.
    - A user who lost the ability gets 403.
    - On a page behind persistent middleware, a model deleted since the page rendered gets 404.
    - Both happen before the component hydrates or any action runs, and `auth`/`guest` run before the others.
    - An app that set `live.persistent_middleware` itself must add `'can'` to get the check.
  - **Live flashes.** A flash set during a Live action shows in that response only, unless the action redirects or navigates. `Live.test()` behaves the same.
  - **`/up` and health checks.** `/up` dispatches `DiagnosingHealth`, and answers 500 "Application experiencing problems" when a listener throws. The exception is reported, and in debug mode the error page shows it. The page is restyled, shows the response time, and is titled with the app's name.

  **New**

  - **Authorization:** `user.can()`, `cannot()`, `cant()` and `canAny()` through `Authorizable` (the kits' `User` uses it). `this.authorize()` and `authorizeForUser()` in controllers that extend the framework's `Controller` (the kits' `Controller` does).
  - **Notifications:** `DatabaseNotification`, `DatabaseNotificationCollection` and `HasDatabaseNotifications` in `@orieljs/database`. Use `unreadNotifications()` rather than `notifications().unread()`, which works but doesn't type-check yet.
  - **Queries and models:** `unless()`, plus `whereLike()`, `orWhereLike()`, `whereNotLike()` and `orWhereNotLike()`, which are case-insensitive by default. Models get static `when()`, `unless()`, `whereLike()` and `whereNotLike()`.
  - **Validation:** the `mimetypes`, `extensions` and `dimensions` rules.
    - `mimetypes` matches the type read from the bytes. Its `image/*` wildcard includes SVG, so use `image` for photos.
    - Types Oriel doesn't detect (video, audio, Office, zip) read as `application/octet-stream` for `mimetypes`; use `mimes` for those.
  - **Live pagination:** `WithPagination` and `<Pagination>`. `paginate()` in a WithPagination component uses the component's page, with links on the page's URL. That covers its `render()`, actions, `mount()`, and any computed getter they read.
  - **Routing:** `BaseRouter.substituteBindings(route, values, container)`. `usePaginationResolvers()` asks a bound `PaginationState` first.
  - **`@orieljs/create`:** `npm create @orieljs` runs `create-oriel-app` at the same version.
  - **Starter kits** (apps generated from alpha.5):
    - status messages in live regions;
    - field errors tied to their inputs with `aria-invalid` and `aria-describedby`;
    - the Settings section marked `aria-current="true"`;
    - the first field focused after a client-side visit (Vue, Solid, Angular);
    - tabs titled "Page – App name" from `VITE_APP_NAME`, with Angular's `createInertiaApp({ title })`.

  **Fixes**

  - Generated Angular apps install with npm; they failed with ERESOLVE. They use `@angular/build` 21.2.26, which clears the piscina advisory (GHSA-67c8-pqhq-4rmx) that npm reported right after `create`.
  - The local and S3 disks know more file types: Office, OpenDocument, 7z, rar, epub, rtf, TIFF, HEIC, more audio and video formats, otf and wasm.
  - `typesPlugin` writes the page and route types once under `vite build --app`.
  - A Solid `Link` renders its class without a trailing space.

## 0.1.0-alpha.4

### Minor Changes

- Add `create-oriel-app` and the starter kits: React, Vue, Svelte, Solid, Angular and Live, each with registration, login, email verification, password reset and profile settings, styled with Tailwind CSS, plus an API-only kit with token authentication. The application skeleton now ships inside `create-oriel-app`. The framework adds signed URLs and the `signed` middleware, rate limiting with the `throttle` middleware, several route files per group, `middleware()` with arrays, JSON error responses for requests that expect JSON, and `HttpRequest.content()`. `isCurrentRoute()` and `currentRoute()` now answer during server-side rendering.

## 0.1.0-alpha.3

### Minor Changes

- Add Live, server-driven components in the style of Livewire (`@orieljs/live`, bundled into `@orieljs/framework`, and the browser runtime `@orieljs/live-client`), and the Inertia adapters for React, Vue, Svelte, Solid and Angular (`@orieljs/inertia-react`, `-vue`, `-svelte`, `-solid`, `-angular`). `Component` from `@orieljs/framework` is now Live's base class; the view function-component type is `ViewComponent`. Route actions accept invokable classes, and `decorators()` from `@orieljs/vite` runs TC39 decorators under Vitest.

## 0.1.0-alpha.2

### Minor Changes

- Add Inertia: server-side responses, shared and deferred props, SSR, the Inertia test assertions and route and page types. Add `@orieljs/vite`, the Vite plugin, and `@orieljs/inertia-client`, the shared client API for the framework adapters. `serve()` now serves files from `public/`.

## 0.1.0-alpha.1

### Minor Changes

- Add routing, HTTP, console, database, validation, auth and sessions, queues and jobs, mail and notifications, cache, events, filesystem and logging, views and testing helpers.
