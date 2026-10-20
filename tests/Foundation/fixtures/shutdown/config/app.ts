export default {
  name: 'Oriel Shutdown Fixture',
  env: 'testing',
  key: `base64:${Buffer.alloc(32, 7).toString('base64')}`,
}
