export default {
  name: 'Oriel Workers Fixture',
  env: 'production',
  debug: false,
  url: 'http://localhost',
  timezone: 'UTC',
  locale: 'en',
  cipher: 'AES-256-GCM',
  key: 'base64:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  previous_keys: [],
  maintenance: { driver: 'file' },
}
