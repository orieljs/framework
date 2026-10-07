import { Route, view } from '@orieljs/framework'

Route.get('/', () => view('welcome')).name('home')

Route.middleware(['auth', 'verified']).group(() => {
  Route.inertia('/dashboard', 'Dashboard').name('dashboard')
})
