export default {
  name: 'Live client',
  // Not 'testing': CSRF stays on, so the client's X-XSRF-TOKEN handling is tested.
  env: 'local',
  debug: false,
  url: 'http://127.0.0.1',
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 5).toString('base64'),
}
