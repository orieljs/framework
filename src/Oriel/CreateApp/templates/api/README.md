# Oriel API

An Oriel application that is an API only: JSON in and out, personal access tokens, no sessions, cookies or views.

`pnpm start` runs the server (`node oriel serve`), and `pnpm test` runs the feature tests in `tests/Feature`:

```sh
pnpm start
pnpm test
```

## Endpoints

| Method | URI | Auth | Answer |
|---|---|---|---|
| POST | `/api/register` | — | 201 `{ user, token }` |
| POST | `/api/login` | — | `{ token }`; 422 on bad credentials, locked for a minute after five failures |
| GET | `/api/user` | token | the user |
| POST | `/api/logout` | token | 204, the token is revoked |
| POST | `/api/forgot-password` | — | `{ status }`, the same answer whether or not the account exists |
| POST | `/api/reset-password` | — | `{ status }`; every token of the user is revoked |

Send the token as `Authorization: Bearer <token>`. The four endpoints without a token are throttled to 60 requests a
minute per client. Errors are JSON under `/api` whatever the `Accept` header (`shouldRenderJsonWhen()` in
`bootstrap/app.ts`).

The reset mail links to `/reset-password/{token}?email=…` on `APP_URL`: that page belongs to your client app, which
posts the token, email and new password to `/api/reset-password`.
