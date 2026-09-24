# @orieljs/framework

The Oriel framework: a Laravel-style, full-stack TypeScript framework for Node.js and Bun.

This package contains the whole framework in one install, the same way `laravel/framework` does.
Each component is also published on its own (`@orieljs/container`, `@orieljs/support`, …) for use outside an Oriel app.

```bash
npm install @orieljs/framework
```

```ts
import { Application } from '@orieljs/framework'
import { HttpKernel } from '@orieljs/framework/contracts'
```

Status: early alpha. APIs will change.
