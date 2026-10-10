import { allowGuests, config, Gate, Route, view } from '@orieljs/framework'
import Archive from '../app/Live/Archive'
import Counter from '../app/Live/Counter'

// Open to guests until config archive.open is false: the test closes it to see an update refused.
Gate.define('read-archive', allowGuests(() => config<boolean>('archive.open', true)))

Route.get('/counter', Counter)
Route.get('/dashboard', () => view('dashboard'))
Route.get('/archive', Archive).middleware('can:read-archive')
