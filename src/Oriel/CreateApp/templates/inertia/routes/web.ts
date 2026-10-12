import { Route, view } from '@orieljs/framework'
import { DashboardController } from '../app/Http/Controllers/DashboardController'

Route.get('/', () => view('welcome')).name('home')

Route.middleware(['auth', 'verified']).group(() => {
  Route.get('dashboard', DashboardController).name('dashboard')
})
