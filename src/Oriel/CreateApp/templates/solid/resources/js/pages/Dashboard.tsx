import { Head } from '@orieljs/inertia-solid'
import AppLayout from '../layouts/AppLayout'

export default function Dashboard() {
  return (
    <div class="grid gap-8">
      <Head title="Dashboard" />

      <h1 class="text-heading font-semibold">Dashboard</h1>
      <section class="card">
        <p class="text-ash">You're logged in!</p>
      </section>
    </div>
  )
}

Dashboard.layout = AppLayout
