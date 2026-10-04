# @orieljs/framework

## 0.1.0-alpha.3

### Minor Changes

- Add Live, server-driven components in the style of Livewire (`@orieljs/live`, bundled into `@orieljs/framework`, and the browser runtime `@orieljs/live-client`), and the Inertia adapters for React, Vue, Svelte, Solid and Angular (`@orieljs/inertia-react`, `-vue`, `-svelte`, `-solid`, `-angular`). `Component` from `@orieljs/framework` is now Live's base class; the view function-component type is `ViewComponent`. Route actions accept invokable classes, and `decorators()` from `@orieljs/vite` runs TC39 decorators under Vitest.

## 0.1.0-alpha.2

### Minor Changes

- Add Inertia: server-side responses, shared and deferred props, SSR, the Inertia test assertions and route and page types. Add `@orieljs/vite`, the Vite plugin, and `@orieljs/inertia-client`, the shared client API for the framework adapters. `serve()` now serves files from `public/`.

## 0.1.0-alpha.1

### Minor Changes

- Add routing, HTTP, console, database, validation, auth and sessions, queues and jobs, mail and notifications, cache, events, filesystem and logging, views and testing helpers.
