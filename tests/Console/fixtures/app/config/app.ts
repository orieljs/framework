// No .env file here: tests/Console/fixtures isn't covered by the root .gitignore's
// `!tests/fixtures/**/.env` exception, so it would be git-ignored. Hard-code what the .env would have set.
export default {
  name: 'Oriel Console Fixture',
  env: 'testing',
}
