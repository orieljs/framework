# Oriel

A new [Oriel](https://orieljs.vercel.app) application, built on
[`@orieljs/framework`](https://www.npmjs.com/package/@orieljs/framework).

## Getting started

Requires Node.js 22+ (or Bun 1.2+). `create-oriel-app` runs the first four steps for you; from a clone, run them
yourself:

    pnpm install
    cp .env.example .env
    node oriel key:generate
    node oriel migrate
    node oriel serve

Then open http://localhost:8000. With Bun, use `bun oriel` instead of `node oriel`.

## Tests

`node oriel test` runs the suite, and `pnpm test:bun` runs the same suite on Bun:

    node oriel test
    pnpm test:bun
