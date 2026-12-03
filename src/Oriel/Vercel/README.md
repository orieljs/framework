# @orieljs/vercel

Deploys an Oriel app to Vercel and runs it live on Vercel's serverless functions. `node oriel vercel:build` writes
Vercel's build output (`.vercel/output`): your `public/` folder as static files, and one Node function holding your
app's code, its production dependencies and a small launcher that boots the app once per function instance. Vercel is
part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it; `@orieljs/vercel` is
also published on its own.

```bash
npm install @orieljs/framework
```

Set the build command of your Vercel project to build the assets, migrate and write the output:

```bash
npm run build && node oriel migrate --force && node oriel vercel:build
```

Your `.env` never goes into the output: set `APP_KEY`, the database URL and the other variables in the Vercel
project's settings.

Documentation: https://orieljs.vercel.app/docs/deployment

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
