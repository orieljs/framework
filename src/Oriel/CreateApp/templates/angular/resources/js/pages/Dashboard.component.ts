import { Component, inject } from '@angular/core'
import { Title } from '@angular/platform-browser'
import { AppLayout } from '@/layouts/AppLayout.component'

@Component({
  selector: 'dashboard-page',
  host: { class: 'contents' },
  template: `
    <div class="grid gap-8">
      <h1 class="text-heading font-semibold">Dashboard</h1>
      <section class="card"><p class="text-ash">You're logged in!</p></section>
    </div>
  `,
})
export default class Dashboard {
  static layout = AppLayout

  constructor() {
    inject(Title).setTitle('Dashboard')
  }
}
