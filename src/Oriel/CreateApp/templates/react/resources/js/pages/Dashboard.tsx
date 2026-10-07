import { Head } from '@orieljs/inertia-react'
import AppLayout from '@/layouts/AppLayout'

export default function Dashboard() {
  return (
    <AppLayout>
      <Head title="Dashboard" />

      <div className="grid gap-8">
        <h1 className="text-heading font-semibold">Dashboard</h1>
        <section className="card">
          <p className="text-ash">You're logged in!</p>
        </section>
      </div>
    </AppLayout>
  )
}
