export default {
  name: 'Fixture',
  env: process.env.APP_ENV ?? 'production',
  nested: { list: ['a'] },
}
