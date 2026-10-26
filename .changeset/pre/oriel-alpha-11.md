---
"@orieljs/framework": patch
---

Static export, Vercel, and scrambled class names.

**New**

- `oriel export` saves your app's pages as files any static host serves. It starts at `/` and the paths you list, follows the links it finds, and writes each page as `path.html` (or `path/index.html`), with `public/` and a `404.html`. It lists your redirects, stops on a page that fails, and never writes into a folder it didn't make. See https://orieljs.vercel.app/docs/export.
- Your app runs live on Vercel. `oriel vercel:build` writes Vercel's build output: `public/` as static files, and your app as one Node function that boots once per instance, logs to stderr and trusts Vercel's proxy. Built assets are cached for a year, as `serve()` sends them. See "Deploying to Vercel" in https://orieljs.vercel.app/docs/deployment. `@orieljs/vercel` is a new package, and part of `@orieljs/framework`.
- The `cache.headers` middleware, Laravel's `SetCacheHeaders`: `cache.headers:public;max_age=3600;s_maxage=86400;stale_while_revalidate=60;etag` sets `Cache-Control` on GET and HEAD responses, and `etag` answers 304 when the page hasn't changed. A response that sets a cookie is left alone, so a CDN never hands one visitor's cookies to the next.
- Class name scrambling. With `obfuscate: true` in `oriel({ … })`, in `vite.config.ts`, a production build gives your classes short, meaningless names, in the CSS, in your scripts, and in the HTML Oriel sends, Live's updates included. Every new app has it on; `npm run dev` and your tests keep the names you wrote. A class built from pieces (`` `btn-${variant}` ``) can't be renamed: the build lists each one, and `obfuscate: { keep: [...] }` keeps names as they are. See "Class name scrambling" in https://orieljs.vercel.app/docs/vite. `@orieljs/obfuscate` is a new package.
- `nodeRequestHandler(app)`, the Node `(req, res)` handler `serve()` uses, for a `node:http` server of your own.

**Fixed**

- `ValidationFactoryImpl.ruleNames()`, and so `oriel ide:info`, lists `bail`, `nullable` and `sometimes`, the flags the validator reads itself.
- The OrielJS extension for VS Code finds Live components written with a mixin (`extends WithPagination(Component)`), from its next version.

**Upgrading**

- `tests/Feature/Boot.test.ts` counts the providers an app boots, and 0.1.0-alpha.11 adds one (`VercelServiceProvider`, for `oriel vercel:build`): change `toHaveLength(24)` to `toHaveLength(25)`.
- To scramble an existing app's class names, add `obfuscate: true` to `oriel({ … })` in `vite.config.ts` and `/bootstrap/cache` to `.gitignore`, then build and read the list of names built from pieces.
