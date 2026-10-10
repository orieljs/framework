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
installer installs the dependencies with the package manager that runs it (or `--pm`), sets the app key, migrates
the SQLite database, builds the assets and initializes a git repository. With npm, pass the options after `--`:

```bash
npm create oriel-app@latest blog -- --inertia=vue --no-git
```

`--help` lists every option.

Status: early alpha. APIs will change.

## License

Apache-2.0. The Oriel name and logo are covered by
[TRADEMARKS.md](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md), not by the license.
