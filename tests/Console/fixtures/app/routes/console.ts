import { Artisan } from '@orieljs/console'

Artisan.command('greet {name}', function (name) {
  this.info(`Hello, ${String(name)}!`)
}).purpose('Greet someone')
