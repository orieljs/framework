export default {
  name: 'Conformance',
  // Not 'testing': CSRF stays on, so the client's X-XSRF-TOKEN handling is part of the suite.
  env: 'local',
  debug: false,
  url: 'http://127.0.0.1',
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 9).toString('base64'),
}
