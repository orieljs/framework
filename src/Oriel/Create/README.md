# @orieljs/create

Creates a new [Oriel](https://orieljs.vercel.app) application from one of the starter kits:

```bash
npm create @orieljs@latest blog
pnpm create @orieljs blog
bun create @orieljs blog
yarn create @orieljs blog
```

It runs [`create-oriel-app`](https://www.npmjs.com/package/create-oriel-app) at exactly its own version, so
`npm create @orieljs` and `npm create oriel-app` are the same installer: the same prompts, options and starter kits.
Pass the options after the name (with npm, after `--`):

```bash
npm create @orieljs@latest blog -- --inertia=vue
pnpm create @orieljs blog --live
```

`--help` lists them all.

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).
