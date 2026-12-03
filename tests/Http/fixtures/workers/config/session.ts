export default {
  driver: 'database',
  lifetime: 120,
  expire_on_close: false,
  encrypt: false,
  table: 'sessions',
  lottery: [0, 100],
  cookie: 'workers_fixture_session',
  path: '/',
  domain: null,
  secure: null,
  http_only: true,
  same_site: 'lax',
}
