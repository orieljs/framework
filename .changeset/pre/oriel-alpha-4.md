---
"@orieljs/framework": minor
---

Add `create-oriel-app` and the starter kits: React, Vue, Svelte, Solid, Angular and Live, each with registration, login, email verification, password reset and profile settings, styled with Tailwind CSS, plus an API-only kit with token authentication. The application skeleton now ships inside `create-oriel-app`. The framework adds signed URLs and the `signed` middleware, rate limiting with the `throttle` middleware, several route files per group, `middleware()` with arrays, JSON error responses for requests that expect JSON, and `HttpRequest.content()`. `isCurrentRoute()` and `currentRoute()` now answer during server-side rendering.
