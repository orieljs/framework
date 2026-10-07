import AppLayout from './components/layouts/app'

/** The dashboard: a plain view in the app layout. */
export default function Dashboard() {
  return (
    <AppLayout title="Dashboard">
      <div class="grid gap-8">
        <h1 class="text-heading font-semibold">Dashboard</h1>
        <section class="card">
          <p class="text-ash">You're logged in!</p>
        </section>
      </div>
    </AppLayout>
  )
}
