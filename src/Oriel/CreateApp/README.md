# create-oriel-app

Creates a new [Oriel](https://orieljs.vercel.app) application from one of the starter kits:

```bash
npm create oriel-app@latest blog
pnpm create oriel-app blog
bun create oriel-app blog
yarn create oriel-app blog
```

`npm create @orieljs@latest blog` runs the same installer through
[`@orieljs/create`](https://www.npmjs.com/package/@orieljs/create), at the same version.

Pick a stack, or answer the prompt:

| Option | Starter kit |
|---|---|
| `--inertia` (or `--inertia=react`) | Inertia with React |
| `--inertia=vue`, `svelte`, `solid` or `angular` | Inertia with Vue, Svelte, Solid or Angular |
| `--live` | Live (server-driven components) |
| `--api` | API only (JSON and personal access tokens) |

Every browser kit comes with registration, login, email verification, password reset and profile settings. The
installer installs the dependencies with the package manager that runs it (or `--pm`): npm, pnpm, Yarn 1, Yarn 4 or
Bun. It then sets the app key, migrates the SQLite database, builds the assets and initializes a git repository. With
npm, pass the options after `--`:

```bash
npm create oriel-app@latest blog -- --inertia=vue --no-git
```

`--help` lists every option. At the end the installer prints what to run while you work: with npm, `cd blog`,
`npm run dev` (the browser kits), then `node oriel serve --watch`, which restarts the server when the app changes.
A Bun app runs `bun oriel`, and `--no-install` puts the install, key, migrate and build commands first.

Documentation: https://orieljs.vercel.app/docs/installation

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
