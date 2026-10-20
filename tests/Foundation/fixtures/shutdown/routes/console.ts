import { Artisan, Log } from '@orieljs/framework'

Artisan.command('shutdown:probe {code=0}', function (code) {
  Log.info('A line from the command')
  this.info('Logged.')
  return Number(code)
})
