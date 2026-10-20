// A script that boots the app, uses the cache (and a database when asked), then shuts the app down. It never calls
// process.exit(): the process ends only if nothing is left open.
import { CacheManager, DatabaseManager } from '@orieljs/framework/contracts'
import { createApp } from './app'

const app = await createApp()
await app.boot()
await app.make(CacheManager).put('shutdown-probe', 'yes', 60)
if (process.env.SHUTDOWN_DB) await app.make(DatabaseManager).connection(process.env.SHUTDOWN_DB).select('select 1 as one')
await app.shutdown()
console.log('Shut down.')
