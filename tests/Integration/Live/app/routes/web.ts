import { Route, view } from '@orieljs/framework'
import Counter from '../app/Live/Counter'

Route.get('/counter', Counter)
Route.get('/dashboard', () => view('dashboard'))
