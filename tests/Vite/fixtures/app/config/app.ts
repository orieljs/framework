export default {
  name: 'Types',
  env: 'testing',
  debug: false,
  url: 'http://localhost',
  cipher: 'AES-256-GCM',
  key: 'base64:' + Buffer.alloc(32, 7).toString('base64'),
}
