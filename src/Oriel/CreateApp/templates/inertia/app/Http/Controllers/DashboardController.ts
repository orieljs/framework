import { inertia, request } from '@orieljs/framework'
import type { User } from '../../Models/User'
import { GettingStarted } from '../../Support/GettingStarted'
import { Controller } from './Controller'

export class DashboardController extends Controller {
  /** Show the dashboard: the Getting started checklist and the app's details in the local environment. */
  async __invoke() {
    const user = (await request().user<User>())!

    return inertia('Dashboard', { gettingStarted: await GettingStarted.for(user) })
  }
}
