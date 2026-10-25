import { Route, view } from '@orieljs/framework'
import { DashboardController } from '../app/Http/Controllers/DashboardController'
import { PostController } from '../app/Http/Controllers/PostController'

Route.get('/', () => view('welcome')).name('home')

Route.middleware(['auth', 'verified']).group(() => {
  Route.get('dashboard', DashboardController).name('dashboard')
})

Route.get('posts', [PostController, 'index']).name('posts.index')
Route.get('posts/{post}', [PostController, 'show']).name('posts.show').middleware('auth')
