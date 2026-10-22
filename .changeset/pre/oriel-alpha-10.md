---
"@orieljs/framework": patch
---

A fix for new apps.

**Fixed**

- A new app's own tests pass again. `tests/Feature/Boot.test.ts` counts the providers an app boots, and 0.1.0-alpha.9 added one (`IdeServiceProvider`, for `oriel ide:info`), so the count is now 24. In an app made with 0.1.0-alpha.9, change `toHaveLength(23)` to `toHaveLength(24)` in `tests/Feature/Boot.test.ts`.
