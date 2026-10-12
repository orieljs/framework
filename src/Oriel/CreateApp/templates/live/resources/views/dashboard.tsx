import { request } from '@orieljs/framework'
import type { User } from '../../app/Models/User'
import { GettingStarted } from '../../app/Support/GettingStarted'
import { firstName } from '../js/names'
import CopyButton from './components/copy-button'
import Icon from './components/icon'
import AppLayout from './components/layouts/app'

/**
 * The dashboard, a plain view: the Getting started checklist and the app's details in the local environment, else a
 * short card. resources/js/app.ts adds the browser's manual tick ("Run the tests") to the count.
 */
export default async function Dashboard() {
  const user = request().user<User>()!
  const gettingStarted = await GettingStarted.for(user)
  const done = gettingStarted?.steps.filter((step) => step.done).length ?? 0

  return (
    <AppLayout title="Dashboard">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="grid gap-1">
          <h1 class="title">Welcome back, {firstName(user.name)}</h1>
          {gettingStarted ? (
            <p class="description" data-steps>
              {done} of {gettingStarted.steps.length} steps done. Each one ticks itself off.
            </p>
          ) : null}
        </div>
        {gettingStarted ? (
          <a class="btn btn-quiet" href="https://github.com/orieljs/framework#readme">
            Read the docs
            <Icon name="external" />
          </a>
        ) : null}
      </div>

      {gettingStarted ? (
        <div class="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
          <section class="card p-0 pb-1.5" aria-labelledby="getting-started">
            <div class="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
              <h2 id="getting-started" class="section-title">
                Get started
              </h2>
              <progress class="progress" max={gettingStarted.steps.length} value={done} aria-labelledby="getting-started"></progress>
            </div>
            <ol>
              {gettingStarted.steps.map((step) => (
                <li class="step" data-done={step.done ? '' : undefined}>
                  {step.key === 'tests' ? (
                    <input id="step-tests" type="checkbox" class="check" />
                  ) : (
                    <span class="check" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  )}
                  <div>
                    {step.key === 'tests' ? (
                      <label for="step-tests" class="step-title">
                        {step.title}
                      </label>
                    ) : (
                      <span class="step-title">
                        {step.title}
                        {step.done ? <span class="sr-only"> (done)</span> : null}
                      </span>
                    )}
                    {step.description ? <span class="step-text">{step.description}</span> : null}
                  </div>
                  {step.command ? <CopyButton command={step.command} /> : null}
                </li>
              ))}
            </ol>
          </section>

          <section class="card" aria-labelledby="your-app">
            <h2 id="your-app" class="section-title mb-2">
              Your app
            </h2>
            <dl class="facts">
              <div>
                <dt>Environment</dt>
                <dd>{gettingStarted.app.environment}</dd>
              </div>
              <div>
                <dt>Oriel</dt>
                <dd>{gettingStarted.app.oriel}</dd>
              </div>
              <div>
                <dt>Runtime</dt>
                <dd>{gettingStarted.app.runtime}</dd>
              </div>
              <div>
                <dt>Database</dt>
                <dd>{gettingStarted.app.database}</dd>
              </div>
              <div>
                <dt>Queue</dt>
                <dd>{gettingStarted.app.queue}</dd>
              </div>
              <div>
                <dt>Mail</dt>
                <dd>{gettingStarted.app.mail}</dd>
              </div>
              {gettingStarted.app.health ? (
                <div>
                  <dt>Health</dt>
                  <dd>
                    {gettingStarted.app.health.healthy ? (
                      <span class="healthy">{gettingStarted.app.health.path} is healthy</span>
                    ) : (
                      <span class="text-danger">{gettingStarted.app.health.path} reports a problem</span>
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        </div>
      ) : (
        <section class="card">
          <p class="text-body">You're logged in!</p>
        </section>
      )}
    </AppLayout>
  )
}
