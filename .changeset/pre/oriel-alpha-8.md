---
"@orieljs/framework": patch
---

A fix for new Live apps.

**Fixed**

- A new Live app's `npm run typecheck` passes again. Its `typecheck` runs `route:types`, which also writes `resources/js/oriel/routes.ts`, the route table of Inertia pages, and that file imports `@orieljs/inertia-client`, which a Live app doesn't install. The Live kit's `resources/js/tsconfig.json` now leaves out `oriel/`. In a Live app made with 0.1.0-alpha.7, add `"exclude": ["oriel"]` to `resources/js/tsconfig.json`.
