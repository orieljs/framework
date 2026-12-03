# @orieljs/collections

Laravel-style `Collection` and `LazyCollection` for TypeScript: a chainable, typed wrapper around arrays and iterables. Query results in Oriel come back as collections. Collections are part of `@orieljs/framework` and re-exported from it. In an app, import them from `@orieljs/framework`; `@orieljs/collections` is also published on its own, for use outside an Oriel app.

```bash
npm install @orieljs/framework
```

```ts title="app/Support/orders.ts"
import { collect } from '@orieljs/framework'

const orders = collect([
  { customer: 'Ada', total: 120 },
  { customer: 'Grace', total: 80 },
  { customer: 'Ada', total: 45 },
])

export const large = orders.where('total', '>', 50).sortByDesc('total')
export const revenue = orders.sum('total')
export const byCustomer = orders.groupBy('customer')
```

`collect()` wraps any iterable in a `Collection`, which offers `map()`, `filter()`, `where()`, `groupBy()`, `keyBy()`, `sortBy()`, `sum()`, `chunk()` and more (`groupBy()` and `keyBy()` return plain objects, since a collection is a list). `LazyCollection.make()` takes a generator function, sync or async, and runs it only as far as it is read, with `for await` or its async `each()` and `collect()`.

Documentation: https://orieljs.vercel.app/docs/collections

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
