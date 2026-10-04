import { Route, view } from '@orieljs/framework'
import Counter from '../app/Live/Counter'
import CreatePost from '../app/Live/Posts/CreatePost'

Route.get('/counter', Counter)
Route.get('/posts/create', CreatePost)
Route.get('/embedded', () => view('embedded'))
