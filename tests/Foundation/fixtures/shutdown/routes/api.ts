import { Log, Route } from '@orieljs/framework'

Route.get('/log', () => {
  Log.info('A line from the request')
  return 'Logged.'
})
