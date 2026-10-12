import { Artisan } from '@orieljs/console'
import { Log } from '@orieljs/log'

Artisan.command('log:line {code=0}', function (code) {
  Log.info('A line from the command')
  this.info('Logged.')
  return Number(code)
})
