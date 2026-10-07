import { Route, view } from '@orieljs/framework'

Route.get('/', () => view('welcome')).name('home')

Route.view('dashboard', 'dashboard').middleware(['auth', 'verified']).name('dashboard')
