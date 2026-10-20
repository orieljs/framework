import { Component, computed, inject, input, signal } from '@angular/core'
import { usePage, type PageProps } from '@orieljs/inertia-angular'
import { setTestsRun, testsRun } from '@/checklist'
import { CopyButton } from '@/components/CopyButton.component'
import { Icon } from '@/components/Icon.component'
import { AppLayout } from '@/layouts/AppLayout.component'
import { firstName } from '@/names'
import { PageTitleService } from '@/services/page-title.service'

@Component({
  selector: 'dashboard-page',
  imports: [CopyButton, Icon],
  host: { class: 'contents' },
  template: `
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="grid gap-1">
        <h1 class="title">Welcome back, {{ firstName(page().props.auth.user?.name ?? '') }}</h1>
        @if (gettingStarted()) {
          <p class="description">{{ done() }} of {{ steps().length }} steps done. Each one ticks itself off.</p>
        }
      </div>
      @if (gettingStarted()) {
        <a class="btn btn-quiet" href="https://orieljs.vercel.app/docs">Read the docs<svg icon="external"></svg></a>
      }
    </div>

    @if (gettingStarted(); as started) {
      <div class="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section class="card p-0 pb-1.5" aria-labelledby="getting-started">
          <div class="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
            <h2 id="getting-started" class="section-title">Get started</h2>
            <progress class="progress" [max]="steps().length" [value]="done()" aria-labelledby="getting-started"></progress>
          </div>
          <ol>
            @for (step of steps(); track step.key) {
              <li class="step" [attr.data-done]="step.done ? '' : null">
                @if (step.key === 'tests') {
                  <input #tests id="step-tests" type="checkbox" class="check" [checked]="step.done" (change)="tick(tests.checked)" />
                } @else {
                  <span class="check" aria-hidden="true"><svg icon="check"></svg></span>
                }
                <div>
                  @if (step.key === 'tests') {
                    <label for="step-tests" class="step-title">{{ step.title }}</label>
                  } @else {
                    <span class="step-title">{{ step.title }}@if (step.done) {<span class="sr-only"> (done)</span>}</span>
                  }
                  @if (step.description) {
                    <span class="step-text">{{ step.description }}</span>
                  }
                </div>
                @if (step.command) {
                  <button copyButton #copy="copyButton" [command]="step.command"></button>
                  <span class="sr-only" aria-live="polite">{{ copy.copied() ? 'Copied' : '' }}</span>
                }
              </li>
            }
          </ol>
        </section>

        <section class="card" aria-labelledby="your-app">
          <h2 id="your-app" class="section-title mb-2">Your app</h2>
          <dl class="facts">
            <div>
              <dt>Environment</dt>
              <dd>{{ started.app.environment }}</dd>
            </div>
            <div>
              <dt>Oriel</dt>
              <dd>{{ started.app.oriel }}</dd>
            </div>
            <div>
              <dt>Runtime</dt>
              <dd>{{ started.app.runtime }}</dd>
            </div>
            <div>
              <dt>Database</dt>
              <dd>{{ started.app.database }}</dd>
            </div>
            <div>
              <dt>Queue</dt>
              <dd>{{ started.app.queue }}</dd>
            </div>
            <div>
              <dt>Mail</dt>
              <dd>{{ started.app.mail }}</dd>
            </div>
            @if (started.app.health; as health) {
              <div>
                <dt>Health</dt>
                <dd>
                  @if (health.healthy) {
                    <span class="healthy">{{ health.path }} is healthy</span>
                  } @else {
                    <span class="text-danger">{{ health.path }} reports a problem</span>
                  }
                </dd>
              </div>
            }
          </dl>
        </section>
      </div>
    } @else {
      <section class="card">
        <p class="text-body">You're logged in!</p>
      </section>
    }
  `,
})
export default class Dashboard {
  static layout = AppLayout

  /** The Getting started checklist and the app's details: in the local environment only, null elsewhere. */
  readonly gettingStarted = input.required<PageProps<'Dashboard'>['gettingStarted']>()

  protected readonly page = usePage()
  protected readonly firstName = firstName

  // "Run the tests" is the one manual tick: the browser keeps it.
  private readonly ticked = signal(testsRun())
  protected readonly steps = computed(() => this.gettingStarted()?.steps.map((step) => (step.key === 'tests' ? { ...step, done: this.ticked() } : step)) ?? [])
  protected readonly done = computed(() => this.steps().filter((step) => step.done).length)

  constructor() {
    inject(PageTitleService).set('Dashboard')
  }

  protected tick(done: boolean): void {
    setTestsRun(done)
    this.ticked.set(done)
  }
}
