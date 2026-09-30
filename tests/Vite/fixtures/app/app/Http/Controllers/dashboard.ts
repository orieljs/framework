import { inertia } from '@orieljs/framework'

export function dashboard() {
  return inertia('Dashboard', { count: 3, recent: [{ id: 1, at: new Date() }] })
}
