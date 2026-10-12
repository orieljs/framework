import { usePage, type PageProps } from '@orieljs/inertia-solid'
import { createSignal, For, onMount, Show } from 'solid-js'
import { setTestsRun, testsRun } from '@/checklist'
import CopyButton from '@/components/CopyButton'
import Icon from '@/components/Icon'
import AppLayout, { PageTitle } from '@/layouts/AppLayout'
import { firstName } from '@/names'

type Step = NonNullable<PageProps<'Dashboard'>['gettingStarted']>['steps'][number]

export default function Dashboard(props: PageProps<'Dashboard'>) {
  const page = usePage()
  // The manual tick lives in the browser: unticked on the server and until the page has loaded.
  const [ticked, setTicked] = createSignal(false)
  onMount(() => setTicked(testsRun()))

  const isDone = (step: Step) => (step.key === 'tests' ? ticked() : step.done)
  const steps = () => props.gettingStarted?.steps ?? []
  const done = () => steps().filter(isDone).length

  const tick = (value: boolean) => {
    setTestsRun(value)
    setTicked(value)
  }

  return (
    <>
      <PageTitle title="Dashboard" />

      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="grid gap-1">
          <h1 class="title">Welcome back, {firstName(page.props.auth.user?.name ?? '')}</h1>
          <Show when={props.gettingStarted}>
            <p class="description">
              {done()} of {steps().length} steps done. Each one ticks itself off.
            </p>
          </Show>
        </div>
        <Show when={props.gettingStarted}>
          <a class="btn btn-quiet" href="https://github.com/orieljs/framework#readme">
            Read the docs
            <Icon name="external" />
          </a>
        </Show>
      </div>

      <Show
        when={props.gettingStarted}
        fallback={
          <section class="card">
            <p class="text-body">You're logged in!</p>
          </section>
        }
      >
        {(gettingStarted) => (
          <div class="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
            <section class="card p-0 pb-1.5" aria-labelledby="getting-started">
              <div class="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
                <h2 id="getting-started" class="section-title">
                  Get started
                </h2>
                <progress class="progress" max={steps().length} value={done()} aria-labelledby="getting-started" />
              </div>
              <ol>
                <For each={steps()}>
                  {(step) => (
                    <li class="step" data-done={isDone(step) ? '' : undefined}>
                      <Show
                        when={step.key === 'tests'}
                        fallback={
                          <span class="check" aria-hidden="true">
                            <Icon name="check" />
                          </span>
                        }
                      >
                        <input id="step-tests" type="checkbox" class="check" checked={ticked()} onChange={(event) => tick(event.currentTarget.checked)} />
                      </Show>
                      <div>
                        <Show
                          when={step.key === 'tests'}
                          fallback={
                            <span class="step-title">
                              {step.title}
                              <Show when={step.done}>
                                <span class="sr-only"> (done)</span>
                              </Show>
                            </span>
                          }
                        >
                          <label for="step-tests" class="step-title">
                            {step.title}
                          </label>
                        </Show>
                        <Show when={step.description}>
                          <span class="step-text">{step.description}</span>
                        </Show>
                      </div>
                      <Show when={step.command}>{(command) => <CopyButton command={command()} />}</Show>
                    </li>
                  )}
                </For>
              </ol>
            </section>

            <section class="card" aria-labelledby="your-app">
              <h2 id="your-app" class="section-title mb-2">
                Your app
              </h2>
              <dl class="facts">
                <div>
                  <dt>Environment</dt>
                  <dd>{gettingStarted().app.environment}</dd>
                </div>
                <div>
                  <dt>Oriel</dt>
                  <dd>{gettingStarted().app.oriel}</dd>
                </div>
                <div>
                  <dt>Runtime</dt>
                  <dd>{gettingStarted().app.runtime}</dd>
                </div>
                <div>
                  <dt>Database</dt>
                  <dd>{gettingStarted().app.database}</dd>
                </div>
                <div>
                  <dt>Queue</dt>
                  <dd>{gettingStarted().app.queue}</dd>
                </div>
                <div>
                  <dt>Mail</dt>
                  <dd>{gettingStarted().app.mail}</dd>
                </div>
                <Show when={gettingStarted().app.health}>
                  {(health) => (
                    <div>
                      <dt>Health</dt>
                      <dd>
                        <Show when={health().healthy} fallback={<span class="text-danger">{health().path} reports a problem</span>}>
                          <span class="healthy">{health().path} is healthy</span>
                        </Show>
                      </dd>
                    </div>
                  )}
                </Show>
              </dl>
            </section>
          </div>
        )}
      </Show>
    </>
  )
}

Dashboard.layout = AppLayout
