export default {
  name: 'Live integration',
  // Not 'testing': CSRF stays on, as in a real app.
  env: 'local',
  debug: false,
  url: 'http://127.0.0.1',
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 9).toString('base64'),
}
