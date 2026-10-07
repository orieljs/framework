# @orieljs/framework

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
