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

`--help` lists them all. The installer works with npm, pnpm, Yarn 1, Yarn 4 and Bun, and uses the one that runs it.
When it is done, it prints the commands to run while you work: with npm, `cd blog`, `npm run dev` (the kits with
pages), then `node oriel serve --watch`. A Bun app runs `bun oriel`.

Documentation: https://orieljs.vercel.app/docs/installation

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
